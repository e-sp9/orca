// Deleting a chat and closing its desktop tab, over typed operations whose replies are checked
// before PodChat reads them. Both are writes: a request the connection dropped under fails now and
// is never sent again on a later reconnect, and a second delete of a chat still being deleted waits
// for the first instead of sending again.
import * as z from 'zod'
import {
  AGENT_SESSION_PHONE_DELETE_RUNTIME_CAPABILITY,
  type OrcaChatDeleteRefusal
} from '../../../../src/shared/agent-session/chat-deletion/orca-chat-delete'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { PodHostLink, PodThreadDeleteOutcome, PodThreadDeletion } from '../core/pod-chat-model'

/** The desktop's wait: the host stops a running chat before it deletes it. */
export const POD_DELETE_TIMEOUT_MS = 120_000
const CLOSE_TIMEOUT_MS = 30_000

const REFUSALS = [
  'workers',
  'group',
  'home',
  'not-found',
  'unavailable'
] as const satisfies readonly OrcaChatDeleteRefusal[]

const deleteResultSchema = z.discriminatedUnion('outcome', [
  z.looseObject({ outcome: z.literal('deleted') }),
  // A reason a newer host adds reads as the plain failure.
  z.looseObject({ outcome: z.literal('refused'), reason: z.enum(REFUSALS).catch('unavailable') })
])

export const agentSessionDelete = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.agent-session-delete',
    method: 'agentSession.delete',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-deleted', deleteResultSchema)
  })
)

export const agentSessionClose = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.agent-session-close',
    method: 'agentSession.close',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-tab-closed', z.looseObject({ ok: z.literal(true) }))
  })
)

/** Delete reaches a host that advertises the phone's delete, while it is connected. */
export function podThreadDeletion(
  capabilities: readonly string[],
  state: PodHostLink['state']
): PodThreadDeletion {
  if (state !== 'connected') {
    return 'offline'
  }
  return capabilities.includes(AGENT_SESSION_PHONE_DELETE_RUNTIME_CAPABILITY)
    ? 'available'
    : 'unsupported'
}

export function createRpcPodChatSessions(client: RpcClient) {
  const deleting = new Map<string, Promise<PodThreadDeleteOutcome>>()

  const send = async (sessionId: string): Promise<PodThreadDeleteOutcome> => {
    const reply = await agentSessionDelete.request(
      client,
      { sessionId },
      { timeoutMs: POD_DELETE_TIMEOUT_MS, budgetSpansConnect: true, failWhenDisconnected: true }
    )
    const result = agentSessionDelete.interpret(reply)
    return result.outcome === 'deleted'
      ? { outcome: 'deleted' }
      : { outcome: 'refused', reason: result.reason }
  }

  /** Deletes the chat by its stable id; the host follows a /clear from either end. */
  const deleteThread = (itemsChatId: string): Promise<PodThreadDeleteOutcome> => {
    const running = deleting.get(itemsChatId)
    if (running) {
      return running
    }
    const started = send(itemsChatId).finally(() => deleting.delete(itemsChatId))
    deleting.set(itemsChatId, started)
    return started
  }

  /** Closes the chat's tab on the host; a bot's chat goes on in the background. */
  const closeThreadTab = async (chatId: string): Promise<void> => {
    const reply = await agentSessionClose.request(
      client,
      { sessionId: chatId },
      { timeoutMs: CLOSE_TIMEOUT_MS, budgetSpansConnect: true, failWhenDisconnected: true }
    )
    agentSessionClose.interpret(reply)
  }

  return { deleteThread, closeThreadTab }
}
