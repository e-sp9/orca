import * as z from 'zod'
import { buildImageDataUri } from '../../../../src/shared/file-preview/image-data-uri'
import { podRead } from './pod-read-options'
import type { PodMediaContext } from './pod-media-workspace'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

import { filePreviewImageSchema } from '../../files/preview/file-preview-reply-schema'

export const attachmentImage = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.refresh-attachment-image',
    method: 'agentSessionAttachment.read',
    acceptance: 'object-result-or-null',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('chat-attachment-image', filePreviewImageSchema)
  })
)

const chatImage = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.workspace-image',
    method: 'files.readChatImage',
    acceptance: 'object-result-or-null',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('chat-host-image', filePreviewImageSchema)
  })
)

export async function readChatImage(ctx: PodMediaContext, path: string) {
  if (!ctx.workspaceId) {
    return null
  }
  const worktree = `id:${ctx.workspaceId}`
  const result = chatImage.interpret(
    await podRead(ctx.client, ctx.signal, (options) =>
      chatImage.request(ctx.client, { worktree, path }, options)
    )
  )
  return result?.isImage && result.content
    ? buildImageDataUri(result.mimeType, result.content)
    : null
}

export const visualImage = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.visual-image',
    method: 'agentSession.readVisualImage',
    acceptance: 'object-result-or-null',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'pod-visual-image',
      z.union([
        z.object({
          ok: z.literal(true),
          revision: z.string().regex(/^[a-f0-9]{16,64}$/),
          mimeType: z.string().regex(/^image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml)$/i),
          sizeBytes: z.number().int().positive(),
          offset: z.number().int().nonnegative(),
          base64: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/)
        }),
        z.object({ ok: z.literal(false), error: z.string() })
      ])
    )
  })
)
