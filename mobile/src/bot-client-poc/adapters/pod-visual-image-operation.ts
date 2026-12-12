import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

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
