import { describe, expect, it } from 'vitest'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { SendRequestOptions } from '../../transport/rpc/unvalidated-rpc-request-port'
import {
  createRpcPodChatSessions,
  POD_DELETE_TIMEOUT_MS,
  podThreadDeletion
} from './rpc-pod-chat-sessions'
import { createRpcPodChat } from './rpc-pod-chat'

type Sent = { method: string; params: unknown; options: SendRequestOptions | undefined }

/** A port that answers each request from `answer`: a result, a refusal, or a thrown transport error. */
function port(answer: (sent: Sent) => Promise<unknown>) {
  const sent: Sent[] = []
  let next = 0
  const client = {
    sendRequest: async (method: string, params?: unknown, options?: SendRequestOptions) => {
      const call = { method, params, options }
      sent.push(call)
      next += 1
      const id = String(next)
      const reply = await answer(call)
      return reply instanceof Refusal
        ? { id, ok: false as const, error: { code: reply.code, message: reply.message } }
        : { id, ok: true as const, result: reply }
    },
    getState: () => 'connected' as const,
    onStateChange: () => () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
  return { client: client as unknown as RpcClient, sent }
}

class Refusal {
  constructor(
    readonly code: string,
    readonly message: string
  ) {}
}

describe('createRpcPodChatSessions', () => {
  it('deletes by the stable chat id with the desktop wait, failing now when disconnected', async () => {
    const { client, sent } = port(async () => ({ outcome: 'deleted' }))
    const sessions = createRpcPodChatSessions(client)
    await expect(sessions.deleteThread('chat-root')).resolves.toEqual({ outcome: 'deleted' })
    expect(sent).toEqual([
      {
        method: 'agentSession.delete',
        params: { sessionId: 'chat-root' },
        options: {
          timeoutMs: POD_DELETE_TIMEOUT_MS,
          budgetSpansConnect: true,
          failWhenDisconnected: true
        }
      }
    ])
    expect(POD_DELETE_TIMEOUT_MS).toBe(120_000)
  })

  it.each(['not-found', 'workers', 'home', 'group', 'unavailable'] as const)(
    'reads a refusal for %s as it was given',
    async (reason) => {
      const { client } = port(async () => ({ outcome: 'refused', reason }))
      await expect(createRpcPodChatSessions(client).deleteThread('c')).resolves.toEqual({
        outcome: 'refused',
        reason
      })
    }
  )

  it("reads a newer host's reason as the plain failure, and rejects a reply of another shape", async () => {
    const newer = port(async () => ({ outcome: 'refused', reason: 'archived' }))
    await expect(createRpcPodChatSessions(newer.client).deleteThread('c')).resolves.toEqual({
      outcome: 'refused',
      reason: 'unavailable'
    })
    const odd = port(async () => ({ outcome: 'maybe' }))
    await expect(createRpcPodChatSessions(odd.client).deleteThread('c')).rejects.toThrow()
    const empty = port(async () => null)
    await expect(createRpcPodChatSessions(empty.client).deleteThread('c')).rejects.toThrow()
  })

  it('rejects when the host refuses the request itself or the link is down', async () => {
    const refused = port(async () => new Refusal('forbidden', 'Only the owner deletes chats'))
    await expect(createRpcPodChatSessions(refused.client).deleteThread('c')).rejects.toThrow(
      'Only the owner deletes chats'
    )
    const offline = port(async () => {
      throw new Error('disconnected')
    })
    await expect(createRpcPodChatSessions(offline.client).deleteThread('c')).rejects.toThrow(
      'disconnected'
    )
  })

  it('sends one delete per chat while it is out, and a new one after it settles', async () => {
    let finish: (value: unknown) => void = () => {}
    const { client, sent } = port(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const sessions = createRpcPodChatSessions(client)
    const first = sessions.deleteThread('c')
    const second = sessions.deleteThread('c')
    await Promise.resolve()
    expect(second).toBe(first)
    expect(sent).toHaveLength(1)
    finish({ outcome: 'deleted' })
    await first
    void sessions.deleteThread('c')
    await Promise.resolve()
    expect(sent).toHaveLength(2)
    finish({ outcome: 'refused', reason: 'not-found' })
  })

  it('closes a tab by its live session and checks the answer', async () => {
    const { client, sent } = port(async () => ({ ok: true }))
    await createRpcPodChatSessions(client).closeThreadTab('live-session')
    expect(sent[0]).toMatchObject({
      method: 'agentSession.close',
      params: { sessionId: 'live-session' },
      options: { failWhenDisconnected: true }
    })
    const odd = port(async () => ({ ok: false }))
    await expect(createRpcPodChatSessions(odd.client).closeThreadTab('x')).rejects.toThrow()
  })
})

describe('podThreadDeletion', () => {
  it('offers delete only on a connected host that takes a phone delete', () => {
    expect(podThreadDeletion(['agent-session.delete.phone.v1'], 'connected')).toBe('available')
    expect(podThreadDeletion(['agentSession.delete.v1'], 'connected')).toBe('unsupported')
    expect(podThreadDeletion(['agent-session.delete.phone.v1'], 'connecting')).toBe('offline')
    expect(podThreadDeletion([], 'disconnected')).toBe('offline')
  })

  it("reads the facade's host capabilities at each look", () => {
    let capabilities: readonly string[] = []
    const { client } = port(async () => ({}))
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      capabilities: () => capabilities
    })
    expect(pod.threadDeletion?.()).toBe('unsupported')
    capabilities = ['agent-session.delete.phone.v1']
    expect(pod.threadDeletion?.()).toBe('available')
  })
})
