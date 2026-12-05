import { describe, expect, it } from 'vitest'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodAskMessage, PodTranscript } from '../core/pod-chat-model'
import { podTapPick } from '../core/pod-ask-answer'
import { createRpcPodChat, podConnectionPath, podHostState } from './rpc-pod-chat'

type Call = { method: string; params: unknown }
type Replies = Record<string, (params: unknown) => unknown>

const bot = (id: string, name: string, chatSessionId: string | null) => ({
  id,
  name,
  folder: name.toLowerCase(),
  folderWorkspaceId: `ws-${id}`,
  agent: 'claude',
  paused: false,
  avatar: null,
  notifications: { needsPermission: false, taskComplete: false, couldNotFinish: false },
  members: [],
  slack: null,
  linear: null,
  github: null,
  google: false,
  chatSessionId
})

const chat = (chatId: string, extra: Record<string, unknown> = {}) => ({
  chatId,
  title: chatId,
  origin: 'home',
  live: 'idle',
  lastActiveAt: 100,
  unread: false,
  closed: false,
  running: [],
  runningTotal: 0,
  finished: [],
  finishedTotal: 0,
  failedTotal: 0,
  ...extra
})

const mutationOk = {
  ok: true,
  replayed: false,
  fence: 5,
  cursor: { epoch: 'e', sequence: 9 },
  value: {}
}

function fakeClient(replies: Replies) {
  const calls: Call[] = []
  const streams: Array<(raw: unknown) => void> = []
  let next = 0
  const port = {
    sendRequest: async (method: string, params?: unknown) => {
      calls.push({ method, params })
      next += 1
      const reply = replies[method]
      return reply
        ? { id: String(next), ok: true as const, result: reply(params) }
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
    getState: () => 'connected' as const,
    getActivePath: () => 'relay' as const,
    onStateChange: () => () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
  return { client: port as unknown as RpcClient, calls, streams }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('host link', () => {
  it('reads the official connection state and path', () => {
    expect(podHostState('handshaking')).toBe('connecting')
    expect(podHostState('auth-failed')).toBe('disconnected')
    expect(podConnectionPath({ getActivePath: () => 'tailscale' })).toBe('direct')
    expect(podConnectionPath({ getActivePath: () => 'relay' })).toBe('relay')
    expect(podConnectionPath({})).toBe('unknown')
  })
})

describe('createRpcPodChat', () => {
  it('lists bots from bots.list with Needs you counts and Home Chat previews from bots.chatTree', async () => {
    const { client, calls } = fakeClient({
      'bots.list': () => ({
        bots: [bot('b1', 'Release', 'home-1'), bot('b2', 'Notes', null)],
        botsEnabled: true,
        hideBotCreatedWorkspaces: false,
        needsYou: { b1: 2 }
      }),
      'bots.chatTree': (params) =>
        (params as { botId: string }).botId === 'b1'
          ? {
              chats: [
                chat('home-1', { preview: 'Waiting on you', lastActiveAt: 500, live: 'needs-you' }),
                chat('t2', { origin: 'chat', live: 'replying', lastActiveAt: 400 })
              ],
              workspaceChats: {}
            }
          : { chats: [], workspaceChats: {} }
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const bots = await pod.listBots()
    expect(bots).toEqual([
      expect.objectContaining({
        id: 'b1',
        homeChatId: 'home-1',
        needsYou: 2,
        working: true,
        preview: 'Waiting on you',
        lastActiveAt: 500
      }),
      expect.objectContaining({ id: 'b2', homeChatId: null, needsYou: 0, preview: null })
    ])
    expect(calls.map((call) => call.method)).toEqual([
      'bots.list',
      'bots.chatTree',
      'bots.chatTree'
    ])
    expect(pod.getHost()).toEqual({ hostId: 'h', name: 'desk', path: 'relay', state: 'connected' })
  })

  it('starts a chat with bots.session.start', async () => {
    const { client, calls } = fakeClient({
      'bots.session.start': () => ({ sessionId: 'new-chat' })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    await expect(pod.startThread('b1')).resolves.toBe('new-chat')
    expect(calls).toEqual([{ method: 'bots.session.start', params: { botId: 'b1' } }])
  })

  it('holds, subscribes, streams the transcript, then sends and answers under its fence', async () => {
    const { client, calls, streams } = fakeClient({
      'agentSession.hold': () => ({ ok: true }),
      'agentSession.release': () => ({ ok: true }),
      // The host echoes the send's own client message id in its submission.
      'agentSession.send': (params) => {
        const clientMessageId = (params as { envelope: { clientOperationId: string } }).envelope
          .clientOperationId
        return {
          ...mutationOk,
          value: {
            clientMessageId,
            submission: {
              clientMessageId,
              fence: 4,
              payloadFingerprint: '0'.repeat(64),
              dispatchState: 'accepted',
              providerItemId: null,
              reason: null,
              submittedAt: 1,
              resolvedAt: 2
            }
          }
        }
      },
      'agentSession.respondToQuestion': () => mutationOk
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const views: PodTranscript[] = []
    const errors: string[] = []

    // Before the snapshot there is no fence, so a write is refused here rather than at the host.
    expect((await pod.send('chat-1', { text: 'early', imagePaths: [] })).status).toBe('rejected')

    const close = pod.openTranscript(
      'chat-1',
      (view) => views.push(view),
      (error) => errors.push(error)
    )
    await flush()
    expect(calls.slice(0, 2).map((call) => call.method)).toEqual([
      'agentSession.hold',
      'agentSession.subscribe'
    ])
    expect(calls[1]?.params).toEqual({ sessionId: 'chat-1' })

    streams[0]?.({
      type: 'snapshot',
      sessionId: 'chat-1',
      fence: 4,
      page: {
        items: [
          {
            itemId: 'q',
            revision: 2,
            sequence: 1,
            observedAt: 1,
            body: {
              kind: 'question',
              question: 'Next?',
              options: [
                { id: 'a', label: 'A' },
                { id: 'b', label: 'B' }
              ],
              resolution: {
                state: 'pending',
                selectedOptionId: null,
                resolvedBy: null,
                resolvedAt: null
              }
            }
          }
        ],
        removedItemIds: []
      }
    })
    expect(views.at(-1)?.fence).toBe(4)

    await expect(
      pod.send('chat-1', { text: 'こんにちは', imagePaths: ['/tmp/a.png'] })
    ).resolves.toEqual({
      status: 'accepted'
    })
    const send = calls.find((call) => call.method === 'agentSession.send')?.params as {
      envelope: { sessionId: string; expectedRuntimeFence: number; payloadFingerprint: string }
      body: { blocks: unknown[] }
    }
    expect(send.envelope).toMatchObject({ sessionId: 'chat-1', expectedRuntimeFence: 4 })
    expect(send.envelope.payloadFingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(send.body.blocks).toEqual([
      { type: 'text', text: 'こんにちは' },
      { type: 'image-ref', path: '/tmp/a.png' }
    ])

    const ask = views.at(-1)?.messages[0] as PodAskMessage
    await expect(pod.answer('chat-1', ask, podTapPick(ask, 'b'))).resolves.toEqual({
      status: 'accepted'
    })
    const answer = calls.find((call) => call.method === 'agentSession.respondToQuestion')?.params
    expect(answer).toMatchObject({
      envelope: { sessionId: 'chat-1', expectedRuntimeFence: 4 },
      itemId: 'q',
      expectedRevision: 2,
      answers: [{ questionId: 'q1', optionIds: ['b'] }]
    })

    close()
    await flush()
    expect(calls.at(-1)?.method).toBe('agentSession.release')
    expect(errors).toEqual([])
  })

  it('reads an inline HTML visual with agentSession.readVisual', async () => {
    const { client, calls } = fakeClient({
      'agentSession.readVisual': () => ({
        ok: true,
        revision: 'abcdef0123456789',
        html: '<p>hi</p>'
      })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    await expect(pod.readVisual('chat-1', 'cost.html')).resolves.toEqual({
      kind: 'ready',
      html: '<p>hi</p>'
    })
    expect(calls[0]).toMatchObject({
      method: 'agentSession.readVisual',
      params: { sessionId: 'chat-1', file: 'cost.html' }
    })
  })
})
