// PodChat's own typed `accounts.list` for usage: an answer counts only on the connection it was
// asked on, and each request takes a ticket as it is sent (its number, and the stream it was asked
// on), so a late answer can be told from a newer one and one asked on an earlier stream from one of
// this stream. A failure is said in PodChat's words; the host's message never leaves.
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { RpcIncompatibleReplyError } from '../../transport/rpc/rpc-incompatible-reply-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { RpcRefusedError } from '../../transport/rpc/rpc-refused-error'
import type { PodUsageRefreshOutcome } from '../core/pod-usage-model'
import type { PodUsageListTicket } from './rpc-pod-chat-usage-merge'
import { PodUsageWireSchema, type PodUsageWire } from './rpc-pod-chat-usage-wire'

export const podUsageRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.usage-read',
    method: 'accounts.list',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-usage', PodUsageWireSchema)
  })
)

export type PodUsageRefreshFailure = Extract<PodUsageRefreshOutcome, { status: 'failed' }>['reason']

/** A failed request in PodChat's own words: its message (the host's, in English) never leaves. */
export function podUsageFailureReason(error: unknown, connected: boolean): PodUsageRefreshFailure {
  if (error instanceof RpcRefusedError) {
    return error.code === 'method_not_found' ? 'unsupported' : 'refused'
  }
  if (error instanceof RpcIncompatibleReplyError) {
    return 'unreadable'
  }
  if (isRpcDeliveryUnknown(error)) {
    return 'timeout'
  }
  return connected ? 'timeout' : 'offline'
}

export type PodUsageListParams = {
  refreshUsage: boolean
  refreshStaleUsage?: boolean
  displayedAccounts?: ['claude', 'codex']
}

export type PodUsageListAnswer = { wire: PodUsageWire; ticket: PodUsageListTicket }

export function createPodUsageListReader(client: RpcClient, ticket: () => PodUsageListTicket) {
  /** When PodChat last asked for a list, for any reason. */
  let lastAt = -Infinity
  return {
    lastAt: () => lastAt,
    /** An `accounts.list` answer, unless the connection it was asked on is gone. */
    async request(
      params: PodUsageListParams,
      timeoutMs: number
    ): Promise<PodUsageListAnswer | null> {
      const generation = client.getGeneration?.()
      const asked = ticket()
      lastAt = Date.now()
      try {
        const reply = await podUsageRead.request(client, params, {
          timeoutMs,
          budgetSpansConnect: true,
          failWhenDisconnected: true
        })
        return client.getGeneration?.() === generation
          ? { wire: podUsageRead.interpret(reply), ticket: asked }
          : null
      } catch (error) {
        if (client.getGeneration?.() !== generation) {
          return null
        }
        throw error
      }
    }
  }
}

export type PodUsageListReader = ReturnType<typeof createPodUsageListReader>
