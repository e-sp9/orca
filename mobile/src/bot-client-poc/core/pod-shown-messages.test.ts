import { describe, expect, it } from 'vitest'
import type { PodMessage, PodPromptMessage } from './pod-chat-model'
import {
  podAnsweredHere,
  podAnswerSettled,
  podAnswerSubmitting,
  podReopenUnlanded
} from './pod-answer-state'
import { podPromptAnsweredLocally, podTapPick } from './pod-ask-answer'
import { podItemAskMessage } from './pod-item-ask'
import { podPinnedBots } from './pod-bot-list'
import {
  createPodPinnedStore,
  parsePodPinned,
  POD_PINNED_DEMO_STORAGE_KEY,
  POD_PINNED_STORAGE_KEY
} from './pod-pinned-store'
import { podPlaceByTime, podShownMessages } from './pod-shown-messages'

const say: PodMessage = {
  kind: 'text',
  id: 't',
  role: 'assistant',
  text: 'hi',
  at: 1,
  streaming: false
}
const shape = {
  body: '',
  decisions: [{ question: 'Go?', replies: [{ label: 'Yes', recommended: true }] }]
}
const ask = (uid: string, chat: string) =>
  podItemAskMessage(
    { uid, number: 1, title: uid, chat: { id: chat } },
    { askId: 'e1', shape, open: [0], askedAt: 1 }
  )

const row = (
  id: string,
  at: number | null,
  role: 'user' | 'assistant' = 'assistant'
): PodMessage => ({
  kind: 'text',
  id,
  role,
  text: id,
  at,
  streaming: false
})
const askAt = (uid: string, at: number | null) => ({ ...ask(uid, 'c1'), at })
const ids = (messages: readonly PodMessage[]) => messages.map((message) => message.id)

describe('podShownMessages in time order', () => {
  it('keeps an answered item above the reply that answered it (the reported bug)', () => {
    const waiting = askAt('a', 100)
    const answered = new Map<string, PodPromptMessage>([
      [waiting.id, podPromptAnsweredLocally(waiting, podTapPick(waiting, '0'))]
    ])
    const transcript = [row('before', 50), row('reply', 200)]
    // Still listed (the host hasn't caught up) and no longer listed: the card sits above the reply.
    expect(ids(podShownMessages(transcript, [waiting], answered, 'c1'))).toEqual([
      'before',
      waiting.id,
      'reply'
    ])
    expect(ids(podShownMessages(transcript, [], answered, 'c1'))).toEqual([
      'before',
      waiting.id,
      'reply'
    ])
  })

  it('places a pending item where it was asked, and last when it is the newest', () => {
    const transcript = [row('r1', 10), row('r2', 30, 'user'), row('r3', 50)]
    expect(ids(podShownMessages(transcript, [askAt('a', 20)], new Map(), 'c1'))).toEqual([
      'r1',
      'item:a:e1',
      'r2',
      'r3'
    ])
    expect(ids(podShownMessages(transcript, [askAt('a', 99)], new Map(), 'c1'))).toEqual([
      'r1',
      'r2',
      'r3',
      'item:a:e1'
    ])
  })

  it('follows a row said at the same moment, and goes first when older than every row', () => {
    const transcript = [row('r1', 10), row('r2', 20)]
    expect(ids(podShownMessages(transcript, [askAt('a', 10)], new Map(), 'c1'))).toEqual([
      'r1',
      'item:a:e1',
      'r2'
    ])
    expect(ids(podShownMessages(transcript, [askAt('a', 1)], new Map(), 'c1'))).toEqual([
      'item:a:e1',
      'r1',
      'r2'
    ])
  })

  it('reads an untimed row as said with the row before it, and puts an untimed item last', () => {
    const transcript = [row('r1', 10), row('r2', null), row('r3', 40)]
    expect(ids(podShownMessages(transcript, [askAt('a', 20)], new Map(), 'c1'))).toEqual([
      'r1',
      'r2',
      'item:a:e1',
      'r3'
    ])
    expect(ids(podShownMessages(transcript, [askAt('a', null)], new Map(), 'c1'))).toEqual([
      'r1',
      'r2',
      'r3',
      'item:a:e1'
    ])
  })

  it('orders several items in one gap oldest first, and works on an empty transcript', () => {
    const late = askAt('late', 25)
    const early = askAt('early', 15)
    expect(
      ids(podShownMessages([row('r1', 10), row('r2', 30)], [late, early], new Map(), 'c1'))
    ).toEqual(['r1', early.id, late.id, 'r2'])
    expect(ids(podShownMessages([], [late, early], new Map(), 'c1'))).toEqual([early.id, late.id])
  })

  it('keeps cards asked at the same moment in the order given, in any slot', () => {
    const cards = ['x', 'y', 'z'].map((id) => row(id, 20))
    expect(ids(podPlaceByTime([row('r1', 10), row('r2', 30)], cards))).toEqual([
      'r1',
      'x',
      'y',
      'z',
      'r2'
    ])
    const untimed = ['p', 'q'].map((id) => row(id, null))
    expect(ids(podPlaceByTime([row('r1', 10)], [...untimed, row('t', 99)]))).toEqual([
      'r1',
      't',
      'p',
      'q'
    ])
  })

  it('reads rows timed out of order on a clock that never runs backwards', () => {
    // r2 was observed late (timed before r1); a card asked at 15 still goes after r1 and r2, not
    // between them, and before r3.
    const rows = [row('r1', 20), row('r2', 5), row('r3', 40)]
    expect(ids(podPlaceByTime(rows, [row('card', 15)]))).toEqual(['card', 'r1', 'r2', 'r3'])
    expect(ids(podPlaceByTime(rows, [row('card', 25)]))).toEqual(['r1', 'r2', 'card', 'r3'])
    expect(ids(podPlaceByTime(rows, [row('card', 20)]))).toEqual(['r1', 'r2', 'card', 'r3'])
  })

  it('treats NaN, Infinity and Date-out-of-range times as no time', () => {
    const rows = [row('r1', 10), row('bad', Number.NaN), row('huge', 9e15), row('r2', 30)]
    for (const bad of [Number.NaN, Infinity, -Infinity, 9e15, -9e15]) {
      expect(ids(podPlaceByTime(rows, [row('card', bad)]))).toEqual([
        'r1',
        'bad',
        'huge',
        'r2',
        'card'
      ])
    }
    // The bad rows count as said with r1, so a card at 20 waits until r2.
    expect(ids(podPlaceByTime(rows, [row('card', 20)]))).toEqual([
      'r1',
      'bad',
      'huge',
      'card',
      'r2'
    ])
  })

  it('places many cards among many rows in one pass, in order', () => {
    const rows = Array.from({ length: 2000 }, (_, index) => row(`r${index}`, index * 10))
    const cards = Array.from({ length: 500 }, (_, index) => row(`c${index}`, 19_995 - index * 40))
    const shown = podPlaceByTime(rows, cards)
    expect(shown).toHaveLength(2500)
    const times = shown.map((message) => message.at ?? 0)
    expect(times.every((at, index) => index === 0 || at >= (times[index - 1] ?? 0))).toBe(true)
  })
})

describe('item cards and later activity', () => {
  it('keeps a card at its ask while later comments move the item’s last activity', () => {
    // The ask was said at 100; a reply at 200; the item's lastActivityAt then moved to 300.
    const card = podItemAskMessage(
      { uid: 'i', number: 1, title: 'i', chat: { id: 'c1' } },
      { askId: 'e1', shape, open: [0], askedAt: 100 }
    )
    const transcript = [row('before', 50), row('reply', 200), row('later', 300)]
    expect(ids(podShownMessages(transcript, [card], new Map(), 'c1'))).toEqual([
      'before',
      card.id,
      'reply',
      'later'
    ])
  })

  it('puts a card whose ask time is unknown last, rather than guessing a time', () => {
    const card = podItemAskMessage(
      { uid: 'i', number: 1, title: 'i', chat: { id: 'c1' } },
      { askId: 'e1', shape, open: [0], askedAt: null }
    )
    expect(card.at).toBeNull()
    expect(ids(podShownMessages([row('a', 50), row('b', 200)], [card], new Map(), 'c1'))).toEqual([
      'a',
      'b',
      card.id
    ])
  })
})

describe('podShownMessages', () => {
  it('puts the chat items after the transcript and shows a local answer at once', () => {
    const waiting = ask('a', 'c1')
    const answered = new Map<string, PodPromptMessage>([
      [waiting.id, podPromptAnsweredLocally(waiting, podTapPick(waiting, '0'))]
    ])
    const shown = podShownMessages([say], [waiting], answered, 'c1')
    expect(shown.map((message) => message.id)).toEqual(['t', waiting.id])
    expect(shown[1]).toMatchObject({
      kind: 'item-ask',
      state: 'answered',
      answered: { '0': ['0'] }
    })
  })

  it('keeps an answered item the host stopped listing, but only in its own chat', () => {
    const done = podPromptAnsweredLocally(ask('a', 'c1'), { optionIds: { '0': ['0'] } })
    const answered = new Map<string, PodPromptMessage>([[done.id, done]])
    expect(podShownMessages([say], [], answered, 'c1').map((message) => message.id)).toEqual([
      't',
      done.id
    ])
    expect(podShownMessages([say], [], answered, 'c2').map((message) => message.id)).toEqual(['t'])
  })
})

describe('an item answer whose delivery was in doubt', () => {
  it('stays a waiting card, then closes with an unknown result once the host stops listing it', () => {
    const waiting = askAt('a', 100)
    const transcript = [row('before', 50)]
    const unknown = podAnswerSettled(
      podAnswerSubmitting(new Map(), waiting, podTapPick(waiting, '0')),
      waiting.id,
      { status: 'unknown' },
      10
    )
    // In doubt: the host stopped listing it, and the card still reads as waiting (結果を確認中).
    const inDoubt = podShownMessages(transcript, [], podAnsweredHere(unknown), 'c1')
    expect(inDoubt.map((message) => ('state' in message ? message.state : null))).toEqual([
      null,
      'pending'
    ])
    // A waiting list asked for after the answer settled leaves it out: the card closes in place.
    const settled = podReopenUnlanded(unknown, { startedSeq: 20, messages: [], itemsChatId: 'c1' })
    const shown = podShownMessages(transcript, [], podAnsweredHere(settled.answers), 'c1')
    expect(ids(shown)).toEqual(['before', waiting.id])
    expect(shown[1]).toMatchObject({ state: 'ended-unknown', answered: {} })
  })
})

describe('pinned store', () => {
  it('reads only a list of ids, the newest nine, and null when nothing usable was saved', () => {
    expect(parsePodPinned(null)).toBeNull()
    expect(parsePodPinned('not json')).toBeNull()
    expect(parsePodPinned('{"a":1}')).toBeNull()
    expect(parsePodPinned('["a", 3, "", "b", "a", "c", "d"]')).toEqual(['a', 'b', 'c', 'd'])
    const eleven = Array.from({ length: 11 }, (_, index) => `b${index}`)
    expect(parsePodPinned(JSON.stringify(eleven))).toEqual(eleven.slice(2))
  })

  it('saves and loads through the given storage', async () => {
    const saved = new Map<string, string>()
    const store = createPodPinnedStore({
      getItem: async (key) => saved.get(key) ?? null,
      setItem: async (key, value) => {
        saved.set(key, value)
      }
    })
    expect(await store.load()).toBeNull()
    await store.save(['x', 'y'])
    expect(saved.get(POD_PINNED_STORAGE_KEY)).toBe('["x","y"]')
    expect(await store.load()).toEqual(['x', 'y'])
  })

  it('keeps the demo host’s pins under their own key, apart from the paired desktop’s', async () => {
    const saved = new Map<string, string>([[POD_PINNED_STORAGE_KEY, '["real"]']])
    const storage = {
      getItem: async (key: string) => saved.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        saved.set(key, value)
      }
    }
    const demo = createPodPinnedStore(storage, POD_PINNED_DEMO_STORAGE_KEY)
    expect(POD_PINNED_DEMO_STORAGE_KEY).not.toBe(POD_PINNED_STORAGE_KEY)
    expect(await demo.load()).toBeNull()
    await demo.save(['release', 'design'])
    expect(saved.get(POD_PINNED_STORAGE_KEY)).toBe('["real"]')
    expect(saved.get(POD_PINNED_DEMO_STORAGE_KEY)).toBe('["release","design"]')
    expect(await createPodPinnedStore(storage).load()).toEqual(['real'])
  })

  it('survives a storage that throws', async () => {
    const store = createPodPinnedStore({
      getItem: async () => {
        throw new Error('locked')
      },
      setItem: async () => {
        throw new Error('locked')
      }
    })
    await expect(store.load()).resolves.toBeNull()
    await expect(store.save(['x'])).resolves.toBeUndefined()
  })

  it('puts the saved pins on the stage and no other bot', () => {
    const bot = (id: string, lastActiveAt: number) => ({
      id,
      name: id,
      homeChatId: null,
      needsYou: 0,
      working: false,
      paused: false,
      preview: null,
      lastActiveAt,
      avatarColor: null,
      workspaceId: null,
      createdAt: null
    })
    const bots = [bot('a', 1), bot('b', 9), bot('c', 5)]
    expect(podPinnedBots(bots, parsePodPinned('["c","a"]') ?? []).map((each) => each.id)).toEqual([
      'c',
      'a'
    ])
  })
})
