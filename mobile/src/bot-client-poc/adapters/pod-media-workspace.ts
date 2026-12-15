import { podRead } from './pod-read-options'
import { terminalArtifactPathResolve } from '../../files/preview/mobile-file-preview-operations'
import { structuredOpenLocation } from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export type PodMediaContext = {
  client: RpcClient
  workspaceId: string | null
  chatId?: string
  signal: AbortSignal
}

export async function withWorkspace<T extends PodMediaContext>(ctx: T): Promise<T> {
  if (ctx.workspaceId || !ctx.chatId || ctx.signal.aborted) {
    return ctx
  }
  const reply = await podRead(ctx.client, ctx.signal, (options) =>
    structuredOpenLocation.request(
      ctx.client,
      { address: `orca_session_id:${ctx.chatId}` },
      options
    )
  )
  const location = reply.ok ? structuredOpenLocation.interpret(reply).location : null
  return location?.kind === 'chat' && location.sessionId === ctx.chatId
    ? { ...ctx, workspaceId: location.worktreeId }
    : ctx
}

export async function resolveFile(ctx: PodMediaContext, pathText: string) {
  if (!ctx.workspaceId || ctx.signal.aborted) {
    return null
  }
  const reply = terminalArtifactPathResolve.interpret(
    await podRead(ctx.client, ctx.signal, (options) =>
      terminalArtifactPathResolve.request(
        ctx.client,
        {
          worktree: `id:${ctx.workspaceId}`,
          pathText,
          crossWorkspace: true
        },
        options
      )
    )
  )
  if (!reply.accepted || !reply.value.exists || reply.value.isDirectory || ctx.signal.aborted) {
    return null
  }
  const { worktree, relativePath, openTarget, absolutePath } = reply.value
  const owner = typeof worktree === 'string' && worktree ? worktree : ctx.workspaceId
  if (openTarget?.kind === 'absolute-file') {
    if (!openTarget.absolutePath || !openTarget.grantId) {
      return null
    }
    return {
      kind: 'absolute' as const,
      path: openTarget.absolutePath,
      params: {
        worktree: `id:${owner}`,
        absolutePath: openTarget.absolutePath,
        grantId: openTarget.grantId
      }
    }
  }
  const relative = openTarget?.relativePath ?? relativePath
  if (typeof relative !== 'string' || !relative) {
    return null
  }
  return {
    kind: 'workspace' as const,
    path: openTarget?.absolutePath ?? (typeof absolutePath === 'string' ? absolutePath : pathText),
    params: { worktree: `id:${owner}`, relativePath: relative }
  }
}
