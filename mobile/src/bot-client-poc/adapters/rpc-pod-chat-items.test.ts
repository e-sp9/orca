import { RpcClientConnectionState } from '../../transport/rpc/rpc-client-connection-state'
import { describe, expect, it, vi } from 'vitest'
import { LogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import {
  BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY
} from '../../../../src/shared/bot-runtime-capabilities'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodMessage, PodItemAskMessage } from '../core/pod-chat-model'
import { FakePodRefusal, fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from './rpc-pod-chat'
import { readPodNeedsYou } from './rpc-pod-chat-items'

const ask = {
  context: 'Staging rehearsal passed.',
  questions: [
    {
      prompt: 'When do we migrate?',
      options: [{ label: 'Tonight', detail: 'quiet hours' }, { label: 'Tomorrow' }],
      recommended: 0
    }
  ]
}

function item(status: string, extra: Record<string, unknown> = {}) {
  return {
    uid: 'item-1',
    number: 12,
    owner: { botId: 'b1', name: null },
    title: 'Migration timing',
    description: null,
    doneMeans: null,
    status,
    chat: { id: 'home-1', kind: 'chat', title: null },
    madeBy: null,
    question: { eventId: 'e41', text: 'When do we migrate?' },
    closeNote: null,
    wait: null,
    links: [],
    version: 3,
    lastEventId: 'e41',
    othersLastEventId: 'e41',
    snoozedUntil: null,
    lastActivityAt: 1000,
    createdAt: 1,
    updatedAt: 1000,
    closedAt: null,
    ...extra
  }
}

const questionEvent = {
  id: 'e41',
  kind: 'commented',
  actor: { kind: 'bot', botId: 'b1', chatId: 'home-1' },
  data: {
    text: 'When do we migrate?',
    ask,
    images: [{ path: '/store/agent-session-attachments/u/diff.png', name: 'diff.png', bytes: 10 }]
  },
  at: 1000
}

const listed = {
  items: [item('needs_you'), item('working', { uid: 'item-2', number: 13 })],
  counts: { needs_you: 1, working: 1 },
  seenEventId: 'e41'
}

const ALL_CAPABILITIES = [
  BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY
]

function pod(
  replies: Parameters<typeof fakeRpcClient>[0],
  capabilities: readonly string[],
  retryDelaysMs?: readonly number[]
) {
  const fake = fakeRpcClient(replies)
  return {
    ...fake,
    pod: createRpcPodChat({
      client: fake.client,
      host: { id: 'h', name: 'desk' },
      capabilities: () => capabilities,
      retryDelaysMs
    })
  }
}

async function firstAsk(facade: ReturnType<typeof pod>['pod']): Promise<PodItemAskMessage> {
  const asks = await facade.listItemAsks('b1', 'home-1')
  expect(asks).toHaveLength(1)
  return asks[0]!
}

describe('Bot item asks over the official item operations', () => {
  it('counts every visible Needs you item by chat even when the chat has no live prompt', async () => {
    const idleChat = { id: 'idle', kind: 'chat', title: 'Gone', gone: true }
    const { client } = fakeRpcClient({
      'bots.items.owner.list': () => ({
        ...listed,
        items: [
          item('needs_you'),
          item('needs_you', { uid: 'item-2', chat: idleChat, question: null }),
          item('needs_you', { uid: 'item-3', chat: idleChat }),
          item('done', { uid: 'closed', chat: idleChat }),
          item('working', { uid: 'item-4', chat: idleChat }),
          item('needs_you', { uid: 'item-5', chat: idleChat, snoozedUntil: 4_000 })
        ]
      })
    })
    const rows = await readPodNeedsYou(client, 'b1', null, 3000, {})
    expect(rows.map((row) => row.itemUid)).toEqual(['item-1', 'item-2', 'item-3'])
    expect(rows[1]).toMatchObject({
      chat: { id: 'idle', gone: true, title: 'Gone' },
      hasLines: false
    })
  })

  it('retains the host refusal when a deleted chat item changes during the write', async () => {
    const gone = item('needs_you', {
      chat: { id: 'home-1', kind: 'chat', title: 'Gone', gone: true }
    })
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => ({ ...listed, items: [gone] }),
        'bots.items.owner.show': () => ({ item: gone, events: [questionEvent] }),
        'bots.items.owner.comment': () =>
          new FakePodRefusal('item_changed', 'この項目は回答前に変わりました')
      },
      ALL_CAPABILITIES
    )
    const card = await firstAsk(facade)
    expect(await facade.answer('home-1', card, podTapPick(card, '0'))).toEqual({
      status: 'rejected',
      message: 'この項目は回答前に変わりました'
    })
    expect(calls.map((c) => c.method)).toEqual([
      'bots.items.owner.list',
      'bots.items.owner.show',
      'bots.items.owner.show',
      'bots.items.owner.comment'
    ])
    expect(calls.at(-1)?.params).toEqual({
      item: 'item-1',
      text: 'Tonight',
      questionId: 'e41',
      requestId: 'needs-you:e41:0'
    })
  })

  it.each([null, { eventId: 'e41', text: '補足だけ' }])(
    'sends a free reply without a decision line (%j)',
    async (question) => {
      const note = item('needs_you', { question })
      const { pod: facade, calls } = pod(
        {
          'bots.items.owner.list': () => ({ ...listed, items: [note] }),
          'bots.items.owner.show': () => ({ item: note, events: [] }),
          'bots.items.owner.comment': () => ({ eventId: 'e42' })
        },
        ALL_CAPABILITIES
      )
      const card = await firstAsk(facade)
      expect(card.context).toBe(question?.text ?? null)
      expect(
        await facade.answer('home-1', card, { optionIds: {}, freeText: { 0: '了解' } })
      ).toEqual({ status: 'accepted' })
      expect(calls.at(-1)?.params).toEqual({
        item: 'item-1',
        text: '了解',
        requestId: expect.any(String),
        ...(question ? { questionId: 'e41' } : {})
      })
    }
  )

  it('keeps proposal comments and --file attachments even when the item has no open question', async () => {
    const working = item('working', { question: null })
    const text =
      '@"' + '/host/agent-session-attachments/00000000-0000-4000-8000-000000000001/page.html"'
    const { pod: facade } = pod(
      {
        'bots.items.owner.list': () => ({ ...listed, items: [working] }),
        'bots.items.owner.show': () => ({
          item: working,
          events: [{ ...questionEvent, data: { text, images: questionEvent.data.images } }]
        })
      },
      []
    )
    const rows = new Promise<PodMessage[]>((resolve) => {
      void facade.listItemAsks('b1', 'home-1', undefined, resolve)
    })
    expect(await rows).toMatchObject([
      { kind: 'text', text, itemHeading: '#12 Migration timing' },
      { kind: 'image', path: '/store/agent-session-attachments/u/diff.png' }
    ])
  })

  it('returns asks before slow comments and reuses only unchanged versions in a long chat', async () => {
    const recent = Array.from({ length: 80 }, (_, n) =>
      item('working', {
        uid: `other-${n}`,
        question: null,
        lastActivityAt: 2000 + n
      })
    )
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    const reads: string[] = []
    const { pod: facade } = pod(
      {
        'bots.items.owner.list': () => ({ ...listed, items: [...recent, item('needs_you')] }),
        'bots.items.owner.show': async (params) => {
          const uid = params && typeof params === 'object' && 'item' in params ? params.item : null
          if (uid === 'item-1') {
            return { item: item('needs_you'), events: [questionEvent] }
          }
          const row = recent.find((entry) => entry.uid === uid)!
          reads.push(row.uid)
          await pending
          return { item: row, events: [] }
        }
      },
      []
    )
    const reload = () => {
      let deliver!: (rows: PodMessage[]) => void
      const media = new Promise<PodMessage[]>((resolve) => {
        deliver = resolve
      })
      return { media, asks: facade.listItemAsks('b1', 'home-1', undefined, deliver) }
    }
    const first = reload()
    expect(await first.asks).toMatchObject([{ askId: 'e41' }])
    const next = reload()
    await next.asks
    release()
    await Promise.all([first.media, next.media])
    expect(reads).toEqual(Array.from({ length: 20 }, (_, n) => `other-${79 - n}`))
    await reload().media
    expect(reads).toHaveLength(20)
    recent[65]!.version += 1
    await reload().media
    expect(reads.slice(20)).toEqual(['other-65'])
  })

  it('recovers the waiting prompt pushed off the page by later proposal comments', async () => {
    const waiting = item('needs_you')
    const { pod: facade } = pod(
      {
        'bots.items.owner.list': () => ({ ...listed, items: [waiting] }),
        'bots.items.owner.show': (p) =>
          p && typeof p === 'object' && 'before' in p && p.before === 'e42'
            ? { item: waiting, events: [questionEvent] }
            : {
                item: waiting,
                events: [
                  {
                    ...questionEvent,
                    id: 'e42',
                    at: 2000,
                    data: { text: '[比較](/tmp/compare.html)' }
                  }
                ],
                earlierCursor: 'e42'
              }
      },
      []
    )
    expect(await firstAsk(facade)).toMatchObject({
      askId: 'e41',
      at: 1000,
      questions: [{ question: 'When do we migrate?' }]
    })
  })

  it('skips item details when the list answers after cancellation', async () => {
    const controller = new AbortController()
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => {
          controller.abort()
          return listed
        },
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] })
      },
      []
    )
    await facade.listItemAsks('b1', 'home-1', controller.signal)
    expect(calls.map((call) => call.method)).toEqual(['bots.items.owner.list'])
  })

  it('lists the chat items waiting on the owner with their open ask and its images', async () => {
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => listed,
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] })
      },
      ALL_CAPABILITIES
    )
    const waiting = await firstAsk(facade)
    expect(calls[0]).toEqual({
      method: 'bots.items.owner.list',
      params: { botId: 'b1', chatId: 'home-1' }
    })
    expect(calls[1]).toMatchObject({
      method: 'bots.items.owner.show',
      params: { item: 'item-1', newest: true }
    })
    expect(waiting).toMatchObject({
      kind: 'item-ask',
      itemNumber: 12,
      askId: 'e41',
      chatId: 'home-1',
      context: 'Staging rehearsal passed.',
      images: [{ path: '/store/agent-session-attachments/u/diff.png', name: 'diff.png' }],
      questions: [
        {
          question: 'When do we migrate?',
          options: [
            { label: 'Tonight', description: 'quiet hours', recommended: true },
            { label: 'Tomorrow', recommended: false }
          ]
        }
      ]
    })
  })

  it("times the card at its ask's event, not the item's last activity", async () => {
    // A later comment (e43 at 5000) moved lastActivityAt past the ask (e41 at 1000).
    const reply = {
      id: 'e43',
      kind: 'commented',
      actor: { kind: 'bot', botId: 'b1', chatId: 'home-1' },
      data: { text: 'Still waiting on you' },
      at: 5000
    }
    const moved = item('needs_you', { lastActivityAt: 5000, updatedAt: 5000, lastEventId: 'e43' })
    const { pod: facade } = pod(
      {
        'bots.items.owner.list': () => ({ ...listed, items: [moved] }),
        'bots.items.owner.show': () => ({ item: moved, events: [questionEvent, reply] })
      },
      ALL_CAPABILITIES
    )
    const waiting = await firstAsk(facade)
    expect(waiting.askId).toBe('e41')
    expect(waiting.at).toBe(1000)
  })

  it('leaves the time unknown when only the list was read', async () => {
    const listedOnly = item('needs_you', {
      lastActivityAt: 5000,
      question: {
        eventId: 'e41',
        text: 'When?',
        decisions: [{ question: 'When?', replies: [{ label: 'Tonight', recommended: true }] }]
      }
    })
    // No `show` reply: the item's own read fails, so the card is built from the list alone.
    const { pod: facade } = pod(
      { 'bots.items.owner.list': () => ({ ...listed, items: [listedOnly] }) },
      ALL_CAPABILITIES
    )
    const waiting = await firstAsk(facade)
    expect(waiting.askId).toBe('e41')
    expect(waiting.at).toBeNull()
  })

  it('re-reads the item, then comments with questionId, requestId and the reply label', async () => {
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => listed,
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] }),
        'bots.items.owner.comment': () => ({ eventId: 'e42' })
      },
      ALL_CAPABILITIES
    )
    const waiting = await firstAsk(facade)
    await expect(facade.answer('home-1', waiting, podTapPick(waiting, '0'))).resolves.toEqual({
      status: 'accepted'
    })
    expect(calls.slice(-2).map((call) => call.method)).toEqual([
      'bots.items.owner.show',
      'bots.items.owner.comment'
    ])
    expect(calls.at(-1)?.params).toEqual({
      item: 'item-1',
      text: 'Tonight',
      questionId: 'e41',
      requestId: 'needs-you:e41:0'
    })
  })

  it('sends neither questionId nor requestId to a host that does not take them', async () => {
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => listed,
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] }),
        'bots.items.owner.comment': () => ({ eventId: 'e42' })
      },
      []
    )
    const waiting = await firstAsk(facade)
    await facade.answer('home-1', waiting, podTapPick(waiting, '1'))
    expect(calls.at(-1)?.params).toEqual({ item: 'item-1', text: 'Tomorrow' })
  })

  it('does not post when the item moved on before the answer went', async () => {
    let shows = 0
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => listed,
        'bots.items.owner.show': () => {
          shows += 1
          return { item: item(shows === 1 ? 'needs_you' : 'done'), events: [questionEvent] }
        },
        'bots.items.owner.comment': () => ({ eventId: 'e42' })
      },
      ALL_CAPABILITIES
    )
    const waiting = await firstAsk(facade)
    const outcome = await facade.answer('home-1', waiting, podTapPick(waiting, '0'))
    expect(outcome.status).toBe('rejected')
    expect(calls.some((call) => call.method === 'bots.items.owner.comment')).toBe(false)
  })
})

describe('host images', () => {
  it('reads an attachment-store image through agentSessionAttachment.read', async () => {
    const { pod: facade, calls } = pod(
      {
        'agentSessionAttachment.read': () => ({
          isImage: true,
          mimeType: 'image/png',
          content: 'iVBOR'
        })
      },
      []
    )
    await expect(
      facade.readImage('/store/agent-session-attachments/u/a.png', 'ws-1')
    ).resolves.toBe('data:image/png;base64,iVBOR')
    expect(calls[0]?.method).toBe('agentSessionAttachment.read')
  })

  it("reads any other host path with files.readChatImage in the chat's workspace", async () => {
    const { pod: facade, calls } = pod(
      { 'files.readChatImage': () => ({ isImage: true, mimeType: 'image/jpeg', content: '/9j/' }) },
      []
    )
    await expect(facade.readImage('/Users/me/shots/s.jpg', 'ws-1')).resolves.toBe(
      'data:image/jpeg;base64,/9j/'
    )
    expect(calls[0]).toMatchObject({
      method: 'files.readChatImage',
      params: { worktree: 'id:ws-1', path: '/Users/me/shots/s.jpg' }
    })
  })

  it("passes the screen's abort signal to the official reader", async () => {
    const reply = { isImage: true, mimeType: 'image/png', content: 'iVBOR' }
    const { pod: facade, calls } = pod({ 'agentSessionAttachment.read': () => reply }, [])
    // Already gone: no read at all.
    const gone = new AbortController()
    gone.abort()
    await expect(
      facade.readImage('/store/agent-session-attachments/u/b.png', 'ws-1', gone.signal)
    ).resolves.toBeNull()
    expect(calls).toEqual([])
    // Gone while the read was out: the late answer is dropped.
    const leaving = new AbortController()
    const read = facade.readImage(
      '/store/agent-session-attachments/u/c.png',
      'ws-1',
      leaving.signal
    )
    leaving.abort()
    await expect(read).resolves.toBeNull()
  })

  it('reads as null when the host refuses, so the bubble keeps its placeholder', async () => {
    const { pod: facade } = pod({}, [])
    await expect(facade.readImage('/Users/me/missing.png', 'ws-1')).resolves.toBeNull()
  })
})

describe('item and image reads across a connection switch', () => {
  const NO_WAIT = [0, 0, 0]

  it("reads a chat's waiting items again when a switch interrupts the list", async () => {
    let lists = 0
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => {
          lists += 1
          if (lists === 1) {
            throw new LogicalClientCutoverError()
          }
          return listed
        },
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] })
      },
      [],
      NO_WAIT
    )
    const waiting = await firstAsk(facade)
    expect(waiting.askId).toBe('e41')
    expect(calls.filter((call) => call.method === 'bots.items.owner.list')).toHaveLength(2)
  })

  it('stops repeating the item list for a chat that is no longer open', async () => {
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => {
          throw new LogicalClientCutoverError()
        }
      },
      [],
      NO_WAIT
    )
    const gone = new AbortController()
    gone.abort()
    await expect(facade.listItemAsks('b1', 'home-1', gone.signal)).rejects.toThrow(
      'RPC interrupted by connection migration'
    )
    expect(calls).toHaveLength(1)
  })

  it('never posts an item answer twice when a switch interrupts the comment', async () => {
    const { pod: facade, calls } = pod(
      {
        'bots.items.owner.list': () => listed,
        'bots.items.owner.show': () => ({ item: item('needs_you'), events: [questionEvent] }),
        'bots.items.owner.comment': () => {
          throw new LogicalClientCutoverError()
        }
      },
      ALL_CAPABILITIES,
      NO_WAIT
    )
    const waiting = await firstAsk(facade)
    const outcome = await facade.answer('home-1', waiting, podTapPick(waiting, '0'))
    expect(outcome.status).not.toBe('accepted')
    expect(calls.filter((call) => call.method === 'bots.items.owner.comment')).toHaveLength(1)
  })

  it('reads an image again when its read crossed a switch, not when the host refused it', async () => {
    let reads = 0
    const fake = fakeRpcClient({
      'agentSessionAttachment.read': () => {
        reads += 1
        if (reads === 1) {
          fake.switchConnection()
          throw new LogicalClientCutoverError()
        }
        return { isImage: true, mimeType: 'image/png', content: 'iVBOR' }
      }
    })
    const facade = createRpcPodChat({
      client: fake.client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(
      facade.readImage('/store/agent-session-attachments/u/switch.png', 'ws-1')
    ).resolves.toBe('data:image/png;base64,iVBOR')
    expect(reads).toBe(2)

    const refused = fakeRpcClient({})
    const refusing = createRpcPodChat({
      client: refused.client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(refusing.readImage('/Users/me/missing.png', 'ws-1')).resolves.toBeNull()
    expect(refused.calls.map((call) => call.method)).toEqual([
      'files.readChatImage',
      'files.resolveTerminalPath'
    ])
  })

  it('does not read an image again for a bubble that left the screen', async () => {
    const leaving = new AbortController()
    const fake = fakeRpcClient({
      'agentSessionAttachment.read': () => {
        fake.switchConnection()
        leaving.abort()
        throw new LogicalClientCutoverError()
      }
    })
    const facade = createRpcPodChat({
      client: fake.client,
      host: { id: 'h', name: 'desk' },
      retryDelaysMs: NO_WAIT
    })
    await expect(
      facade.readImage('/store/agent-session-attachments/u/left.png', 'ws-1', leaving.signal)
    ).resolves.toBeNull()
    expect(fake.calls).toHaveLength(1)
  })
})

function pendingLink() {
  const link = new RpcClientConnectionState({
    endpoint: 'ws://localhost',
    getReconnectAttempt: () => 1,
    isClosed: () => false
  })
  link.publish('connecting')
  return link
}

it('bounds bot, thread and item waits across repeated connection attempts', async () => {
  vi.useFakeTimers()
  try {
    const link = pendingLink()
    const { client } = fakeRpcClient({}, undefined, link)
    const facade = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const settled = vi.fn()
    const reads = Promise.allSettled([
      facade.listBots(),
      facade.listThreads('b1'),
      facade.listItemAsks('b1', 'home-1')
    ]).then(settled)
    await vi.advanceTimersByTimeAsync(12000)
    link.publish('reconnecting')
    link.publish('connecting')
    await vi.advanceTimersByTimeAsync(2999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await reads
    expect(settled).toHaveBeenCalledWith(
      Array.from({ length: 3 }, () => ({
        status: 'rejected',
        reason: expect.objectContaining({
          message: expect.stringContaining('Timed out while connecting')
        })
      }))
    )
  } finally {
    vi.useRealTimers()
  }
})

it('releases the shared media read after a timeout so the same version can load on recovery', async () => {
  vi.useFakeTimers()
  try {
    const link = pendingLink()
    const working = item('working', { question: null })
    let interrupt = true
    const { client } = fakeRpcClient(
      {
        'bots.items.owner.list': () => {
          if (interrupt) {
            link.publish('reconnecting')
          }
          return { ...listed, items: [working] }
        },
        'bots.items.owner.show': () => ({ item: working, events: [questionEvent] })
      },
      undefined,
      link
    )
    const facade = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const media = () =>
      new Promise<PodMessage[]>((resolve, reject) => {
        void facade.listItemAsks('b1', 'home-1', undefined, resolve).catch(reject)
      })
    link.publish('connected')
    const first = media()
    await vi.advanceTimersByTimeAsync(15000)
    expect(await first).toEqual([])
    interrupt = false
    link.publish('connected')
    expect(await media()).toContainEqual(expect.objectContaining({ kind: 'image' }))
  } finally {
    vi.useRealTimers()
  }
})

it('allows a twenty-second reply after ten seconds spent connecting', async () => {
  vi.useFakeTimers()
  try {
    const link = pendingLink()
    const reply = Promise.withResolvers<void>()
    const { client } = fakeRpcClient(
      {
        'bots.list': async () => {
          await reply.promise
          return { bots: [], botsEnabled: true, hideBotCreatedWorkspaces: false, needsYou: {} }
        }
      },
      undefined,
      link
    )
    const facade = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const result = facade.listBots()
    await vi.advanceTimersByTimeAsync(10_000)
    link.publish('connected')
    await vi.advanceTimersByTimeAsync(20_000)
    reply.resolve()
    await expect(result).resolves.toEqual([])
  } finally {
    vi.useRealTimers()
  }
})
