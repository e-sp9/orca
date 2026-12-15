import { describe, expect, it, vi } from 'vitest'
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import { LogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { PodAskMessage, PodTranscript } from '../core/pod-chat-model'
import { podTapPick } from '../core/pod-ask-answer'
import { POD_SWITCH_INTERRUPTED, PodReadError, podReadFailure } from '../core/pod-read-recovery'
import { fakeRpcClient as fakeClient } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChat, podConnectionPath, podHostState } from './rpc-pod-chat'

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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('host link', () => {
  it('reads the official connection state and path', () => {
    expect(podHostState('handshaking')).toBe('connecting')
    expect(podHostState('auth-failed')).toBe('disconnected')
    expect(podConnectionPath({ getActivePath: () => 'tailscale' })).toBe('direct')
    expect(podConnectionPath({ getActivePath: () => 'relay' })).toBe('relay')
    expect(podConnectionPath({})).toBe('unknown')
  })

  it('does not keep a nominal LAN connection on a relay endpoint or a pending relay migration', () => {
    const lan = { getActivePath: () => 'lan' as const }
    expect(podConnectionPath(lan, 'ws://192.168.1.10:6768')).toBe('direct')
    expect(podConnectionPath(lan, 'wss://relay.onorca.dev/')).toBe('relay')
    expect(podConnectionPath(lan, 'orca-relay:unavailable')).toBe('unknown')
    expect(podConnectionPath({ ...lan, getPendingPath: () => 'relay' })).toBe('relay')
  })
})

describe('createRpcPodChat', () => {
  it('uses the host’s newer reply after closing a transcript', async () => {
    let home = chat('home', { liveSessionId: 'live-home', preview: 'NO_REPLY' })
    const { client, streams } = fakeClient({
      'bots.list': () => ({
        bots: [bot('b1', 'Notes', 'live-home')],
        botsEnabled: true,
        hideBotCreatedWorkspaces: false,
        needsYou: {}
      }),
      'bots.chatTree': () => ({ chats: [home], workspaceChats: {} }),
      'agentSession.hold': () => mutationOk,
      'agentSession.release': () => mutationOk
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const close = pod.openTranscript(
      'live-home',
      () => {},
      () => {}
    )
    await flush()
    streams[0]?.({
      type: 'snapshot',
      sessionId: 'live-home',
      fence: 5,
      page: {
        items: [
          {
            itemId: 'reply',
            sequence: 1,
            revision: 1,
            observedAt: 100,
            body: {
              kind: 'message',
              role: 'assistant',
              blocks: [{ type: 'text', text: '前の返信です' }]
            }
          }
        ],
        removedItemIds: []
      }
    })
    close()
    expect(await pod.listThreads('b1')).toMatchObject([{ preview: '前の返信です' }])

    home = chat('home', {
      liveSessionId: 'live-home',
      preview: '新しい返信です',
      lastActiveAt: 101
    })
    expect(await pod.listThreads('b1')).toMatchObject([{ preview: '新しい返信です' }])
    expect(await pod.listBots()).toMatchObject([{ preview: '新しい返信です' }])
  })

  it('keeps the chat’s own preview when its last turn was closed by crash recovery', async () => {
    const home = chat('home', {
      liveSessionId: 'live-home',
      preview: 'NO_REPLY',
      lastActiveAt: 180
    })
    const { client, streams } = fakeClient({
      'bots.chatTree': () => ({ chats: [home], workspaceChats: {} }),
      'agentSession.hold': () => mutationOk,
      'agentSession.release': () => mutationOk
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const close = pod.openTranscript(
      'live-home',
      () => {},
      () => {}
    )
    await flush()
    streams[0]?.({
      type: 'snapshot',
      sessionId: 'live-home',
      fence: 5,
      page: {
        items: [
          {
            itemId: 'reply',
            sequence: 1,
            revision: 2,
            observedAt: 100,
            // The host reads the recovered turn's end as its last activity (180).
            recovered: true,
            recoveredAt: 180,
            body: {
              kind: 'message',
              role: 'assistant',
              blocks: [{ type: 'text', text: '復旧前の返信です' }]
            }
          }
        ],
        removedItemIds: []
      }
    })
    close()
    expect(await pod.listThreads('b1')).toMatchObject([{ preview: '復旧前の返信です' }])
  })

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
                chat('home-1', {
                  preview: botChatPreviewText('`_ready_`'),
                  lastActiveAt: 500,
                  live: 'needs-you'
                }),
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
        preview: '_ready_',
        lastActiveAt: 500
      }),
      expect.objectContaining({ id: 'b2', homeChatId: null, needsYou: 0, preview: null })
    ])
    expect(calls.map((call) => call.method)).toEqual([
      'bots.list',
      'bots.chatTree',
      'bots.chatTree'
    ])
    expect(pod.getHost()).toEqual({
      hostId: 'h',
      name: 'desk',
      path: 'relay',
      state: 'connected',
      epoch: 1
    })
  })

  it("keeps the tree's open-chat facts and counts only open chats for the list", async () => {
    const runs = Array.from({ length: 100 }, (_, index) =>
      chat(`run-${index}`, { origin: 'automation', title: `Digest run ${index}`, tab: false })
    )
    const { client } = fakeClient({
      'bots.list': () => ({
        bots: [bot('b1', 'Release', 'home-1')],
        botsEnabled: true,
        hideBotCreatedWorkspaces: false,
        needsYou: {}
      }),
      'bots.chatTree': () => ({
        chats: [
          chat('home-1', { tab: false }),
          chat('old-home', { closed: true, closedAt: 50, tab: false }),
          chat('side-1', {
            origin: 'side',
            tab: true,
            liveSessionId: 'side-1-live',
            homeOf: 'Aki'
          }),
          chat('run:r1', {
            origin: 'automation',
            tab: false,
            live: 'replying',
            run: { automationId: 'a1', runId: 'r1', paneKey: 'p' }
          }),
          chat('bot-group-member-x', { origin: 'side', tab: false, liveSessionId: 7 }),
          ...runs
        ],
        workspaceChats: {}
      })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const [listed] = await pod.listBots()
    // Home without a tab and the side chat's tab: not the hundred runs nor the terminal run.
    expect(listed?.chatCount).toBe(2)
    expect(listed?.chatIds?.open).toEqual(['home-1', 'side-1'])
    expect(listed?.chatIds?.past).toHaveLength(102)
    const threads = await pod.listThreads('b1')
    const byId = (id: string) => threads.find((each) => each.itemsChatId === id)
    expect(byId('home-1')).toMatchObject({ home: true, origin: 'home', tab: false })
    expect(byId('old-home')).toMatchObject({
      home: false,
      origin: 'home',
      closed: true,
      closedAt: 50
    })
    expect(byId('side-1')).toMatchObject({
      chatId: 'side-1-live',
      tab: true,
      homeOf: 'Aki',
      origin: 'side'
    })
    expect(byId('run:r1')).toMatchObject({ run: { automationId: 'a1', runId: 'r1' } })
    // A non-string live session from the wire is not taken as an id.
    expect(byId('bot-group-member-x')).toMatchObject({
      chatId: 'bot-group-member-x',
      groupRoom: true
    })
    expect(byId('run-0')).toMatchObject({ origin: 'automation', tab: false })
  })

  it('finds working bots beyond the preview limit and distinguishes unread trees', async () => {
    const { client } = fakeClient({
      'bots.list': () => ({
        ...botsList(),
        bots: Array.from({ length: 14 }, (_, index) => bot(`b${index + 1}`, 'Bot', 'home'))
      }),
      'bots.chatTree': (params) => {
        const { botId } = params as { botId: string }
        if (botId === 'b14') {
          throw new Error('tree unavailable')
        }
        return {
          chats: [chat('home', { preview: 'Home', live: botId === 'b13' ? 'replying' : 'idle' })],
          workspaceChats: {}
        }
      }
    })
    const bots = await createRpcPodChat({ client, host: { id: 'h', name: 'desk' } }).listBots()
    expect(bots[11]).toMatchObject({ id: 'b12', working: false, preview: 'Home' })
    expect(bots[12]).toMatchObject({ id: 'b13', working: true, preview: null })
    expect(bots[13]).toMatchObject({ id: 'b14', working: null, preview: null })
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
      html: '<p>hi</p>',
      hasLocalImages: false
    })
    expect(calls[0]).toMatchObject({
      method: 'agentSession.readVisual',
      params: { sessionId: 'chat-1', file: 'cost.html' }
    })
  })
})

const botsList = () => ({
  bots: [bot('b1', 'Release', 'home-1')],
  botsEnabled: true,
  hideBotCreatedWorkspaces: false,
  needsYou: {}
})

const noChats = () => ({ chats: [], workspaceChats: {} })

/** Throws the official cutover error for the first `times` calls, then answers. */
function interruptedFirst<T>(times: number, answer: () => T): () => T {
  let calls = 0
  return () => {
    calls += 1
    if (calls <= times) {
      throw new LogicalClientCutoverError()
    }
    return answer()
  }
}

const NO_WAIT = [0, 0, 0]

describe('reads across a connection switch', () => {
  it('skips bot previews when the list answers after cancellation', async () => {
    const controller = new AbortController()
    const { client, calls } = fakeClient({
      'bots.list': () => {
        controller.abort()
        return botsList()
      },
      'bots.chatTree': noChats
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    await pod.listBots(controller.signal)
    expect(calls.map((call) => call.method)).toEqual(['bots.list'])
  })

  it('cancels a scheduled visual retry when the reader leaves', async () => {
    vi.useFakeTimers()
    try {
      const controller = new AbortController()
      const rpc = fakeClient({
        'agentSession.readVisual': () => {
          rpc.switchConnection()
          throw new LogicalClientCutoverError()
        }
      })
      const pod = createRpcPodChat({ client: rpc.client, host: { id: 'h', name: 'desk' } })
      const read = pod.readVisual('chat-1', 'cost.html', controller.signal)
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(1)
      controller.abort()
      expect(vi.getTimerCount()).toBe(0)
      await vi.runAllTimersAsync()
      await expect(read).resolves.toEqual({ kind: 'unavailable', reason: 'unreachable' })
      expect(rpc.calls).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads the bot list again when a switch interrupts it', async () => {
    const { client, calls } = fakeClient({
      'bots.list': interruptedFirst(1, botsList),
      'bots.chatTree': interruptedFirst(1, noChats)
    })
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(pod.listBots()).resolves.toEqual([expect.objectContaining({ id: 'b1' })])
    expect(calls.map((call) => call.method)).toEqual([
      'bots.list',
      'bots.list',
      'bots.chatTree',
      'bots.chatTree'
    ])
  })

  it('fails with the switch named in Japanese and the transport words as detail once repeats run out', async () => {
    const { client, calls } = fakeClient({
      'bots.list': interruptedFirst(99, botsList)
    })
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    const failure: unknown = await pod.listBots().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(PodReadError)
    expect(podReadFailure(failure)).toEqual({
      reason: POD_SWITCH_INTERRUPTED,
      detail: 'RPC interrupted by connection migration'
    })
    expect(calls.filter((call) => call.method === 'bots.list')).toHaveLength(NO_WAIT.length + 1)
  })

  it('does not repeat a list the host refused, and stops for a screen that left', async () => {
    const refused = fakeClient({
      'bots.list': () => {
        throw new Error('host is busy')
      }
    })
    const pod = createRpcPodChat({
      client: refused.client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    expect(podReadFailure(await pod.listBots().catch((error: unknown) => error))).toEqual({
      reason: null,
      detail: 'host is busy'
    })
    expect(refused.calls).toHaveLength(1)

    const switching = fakeClient({ 'bots.list': interruptedFirst(99, botsList) })
    const left = createRpcPodChat({
      client: switching.client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    const gone = new AbortController()
    gone.abort()
    await expect(left.listBots(gone.signal)).rejects.toBeInstanceOf(PodReadError)
    expect(switching.calls).toHaveLength(1)
  })

  it("reads a bot's chats again when a switch interrupts them", async () => {
    const { client, calls } = fakeClient({
      'bots.chatTree': interruptedFirst(2, () => ({ chats: [chat('home-1')], workspaceChats: {} }))
    })
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(pod.listThreads('b1')).resolves.toEqual([
      expect.objectContaining({ chatId: 'home-1', home: true })
    ])
    expect(calls).toHaveLength(3)
  })

  it('reports the host link with the connection epoch a switch moves', () => {
    const { client, switchConnection } = fakeClient({})
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    expect(pod.getHost().epoch).toBe(1)
    switchConnection()
    expect(pod.getHost().epoch).toBe(2)
  })

  it('never sends a message or an answer again after a switch: both settle as unknown', async () => {
    const { client, calls, streams } = fakeClient({
      'agentSession.hold': () => ({ ok: true }),
      'agentSession.release': () => ({ ok: true }),
      'agentSession.send': () => {
        throw new LogicalClientCutoverError()
      },
      'agentSession.respondToQuestion': () => {
        throw new LogicalClientCutoverError()
      }
    })
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    const views: PodTranscript[] = []
    const close = pod.openTranscript(
      'chat-1',
      (view) => views.push(view),
      () => {}
    )
    await flush()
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
              options: [{ id: 'a', label: 'A' }],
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
    await expect(pod.send('chat-1', { text: 'once', imagePaths: [] })).resolves.toEqual({
      status: 'unknown'
    })
    const ask = views.at(-1)?.messages[0] as PodAskMessage
    await expect(pod.answer('chat-1', ask, podTapPick(ask, 'a'))).resolves.toEqual({
      status: 'unknown'
    })
    expect(calls.filter((call) => call.method === 'agentSession.send')).toHaveLength(1)
    expect(calls.filter((call) => call.method === 'agentSession.respondToQuestion')).toHaveLength(1)
    close()
  })
})

describe('desktop pictures', () => {
  it("keeps each bot's desktop avatar from bots.list", async () => {
    const { client } = fakeClient({
      'bots.list': () => ({
        ...botsList(),
        bots: [
          { ...bot('b1', 'Release', 'home-1'), avatar: 'upload:7c5b43ed', avatarColor: null },
          { ...bot('b2', 'Notes', null), avatar: 'mascot:A1', avatarColor: '#de534e' }
        ]
      }),
      'bots.chatTree': noChats
    })
    const bots = await createRpcPodChat({ client, host: { id: 'h', name: 'desk' } }).listBots()
    expect(bots.map(({ avatar, avatarColor }) => ({ avatar, avatarColor }))).toEqual([
      { avatar: 'upload:7c5b43ed', avatarColor: null },
      { avatar: 'mascot:A1', avatarColor: '#de534e' }
    ])
  })

  it("reads a bot's upload with the official bots.avatar.read, as a PNG data URI", async () => {
    const { client, calls } = fakeClient({
      'bots.avatar.read': (params) => ({
        png: (params as { botId: string }).botId === 'b1' ? 'iVBORw0KGgo=' : null
      })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    await expect(pod.readBotAvatar?.('b1')).resolves.toBe('data:image/png;base64,iVBORw0KGgo=')
    await expect(pod.readBotAvatar?.('b2')).resolves.toBeNull()
    expect(calls).toEqual([
      { method: 'bots.avatar.read', params: { botId: 'b1' } },
      { method: 'bots.avatar.read', params: { botId: 'b2' } }
    ])
  })

  it('answers no picture from a host without the read, and fails a refused read so it goes again', async () => {
    const older = createRpcPodChat({
      client: fakeClient({}).client,
      host: { id: 'h', name: 'desk' }
    })
    await expect(older.readBotAvatar?.('b1')).resolves.toBeUndefined()
    const refusing = createRpcPodChat({
      client: fakeClient({
        'bots.avatar.read': () => {
          throw new Error('bot not found')
        }
      }).client,
      host: { id: 'h', name: 'desk' }
    })
    await expect(refusing.readBotAvatar?.('b1')).rejects.toThrow()
    const malformed = createRpcPodChat({
      client: fakeClient({ 'bots.avatar.read': () => ({ picture: 'nope' }) }).client,
      host: { id: 'h', name: 'desk' }
    })
    await expect(malformed.readBotAvatar?.('b1')).rejects.toThrow()
  })

  it('reads a picture again when a connection switch interrupts it', async () => {
    const { client, calls } = fakeClient({
      'bots.avatar.read': interruptedFirst(1, () => ({ png: 'AAAA' }))
    })
    const pod = createRpcPodChat({
      client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(pod.readBotAvatar?.('b1')).resolves.toBe('data:image/png;base64,AAAA')
    expect(calls.map((call) => call.method)).toEqual(['bots.avatar.read', 'bots.avatar.read'])
  })
})
