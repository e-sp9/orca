import { describe, expect, it } from 'vitest'
import {
  BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY
} from '../../../../src/shared/bot-runtime-capabilities'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodItemAskMessage } from '../core/pod-chat-model'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from './rpc-pod-chat'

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

function pod(replies: Parameters<typeof fakeRpcClient>[0], capabilities: readonly string[]) {
  const fake = fakeRpcClient(replies)
  return {
    ...fake,
    pod: createRpcPodChat({
      client: fake.client,
      host: { id: 'h', name: 'desk' },
      capabilities: () => capabilities
    })
  }
}

async function firstAsk(facade: ReturnType<typeof pod>['pod']): Promise<PodItemAskMessage> {
  const asks = await facade.listItemAsks('b1', 'home-1')
  expect(asks).toHaveLength(1)
  return asks[0]!
}

describe('Bot item asks over the official item operations', () => {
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

  it('reads as null when the host refuses, so the bubble keeps its placeholder', async () => {
    const { pod: facade } = pod({}, [])
    await expect(facade.readImage('/Users/me/missing.png', 'ws-1')).resolves.toBeNull()
  })
})
