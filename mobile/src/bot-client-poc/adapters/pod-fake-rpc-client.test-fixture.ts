// A fake RpcClient for adapter tests: canned replies by method (a reply that throws rejects the
// request), a record of every call, the subscribe listeners so a test can push stream frames, and
// the connection epoch a switch moves.
import { withTimeoutResult } from '../../../../src/shared/concurrency/promise-timeout-fallback'
import { folderIdOfSelector } from '../../../../src/shared/workspace/identity/workspace-scope'
import type { RpcClientConnectionState } from '../../transport/rpc/rpc-client-connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export class FakePodRefusal {
  constructor(
    readonly code: string,
    readonly message: string
  ) {}
}

export type FakeRpcCall = { method: string; params: unknown }
export type FakeRpcReplies = Record<string, (params: unknown) => unknown>

export function fakeRpcClient(
  replies: FakeRpcReplies,
  folderId?: string,
  connection?: RpcClientConnectionState
) {
  const calls: FakeRpcCall[] = []
  const streams: Array<(raw: unknown) => void> = []
  let next = 0
  let generation = 1
  const port = {
    sendRequest: async (method: string, params?: unknown, options?: { timeoutMs?: number }) => {
      if (connection) {
        await connection.waitForConnected(options?.timeoutMs)
      }
      calls.push({ method, params })
      next += 1
      if (
        folderId &&
        method.startsWith('files.') &&
        (!params ||
          typeof params !== 'object' ||
          !('worktree' in params) ||
          typeof params.worktree !== 'string' ||
          !params.worktree.startsWith('id:folder:') ||
          folderIdOfSelector(params.worktree) !== folderId)
      ) {
        return {
          id: String(next),
          ok: false as const,
          error: { code: 'not_found', message: 'Workspace not found' }
        }
      }
      const reply = Object.hasOwn(replies, method) ? replies[method] : undefined
      if (connection && reply && options?.timeoutMs) {
        const response = await withTimeoutResult(Promise.resolve(reply(params)), options.timeoutMs)
        if (!response.ok) {
          throw new Error('Request timed out')
        }
        return { id: String(next), ok: true as const, result: response.value }
      }
      const result = await reply?.(params)
      if (result instanceof FakePodRefusal) {
        return {
          id: String(next),
          ok: false as const,
          error: { code: result.code, message: result.message }
        }
      }
      return reply
        ? { id: String(next), ok: true as const, result }
        : {
            id: String(next),
            ok: false as const,
            error: { code: 'method_not_found', message: method }
          }
    },
    subscribe: (method: string, params: unknown, onData: (raw: unknown) => void) => {
      calls.push({ method, params })
      streams.push(onData)
      return () => {}
    },
    getState: () => connection?.get() ?? 'connected',
    getActivePath: () => 'relay' as const,
    getGeneration: () => generation,
    getLastConnectedAt: () => 1,
    onStateChange: (listener: Parameters<RpcClient['onStateChange']>[0]) =>
      connection?.addListener(listener) ?? (() => {})
  }
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
    client: port as unknown as RpcClient,
    calls,
    streams,
    /** The transport moved to a new connection (Direct ⇄ Relay, a replacement session). */
    switchConnection: () => {
      generation += 1
    }
  }
}
