import { describe, expect, it } from 'vitest'
import type { PodBot, PodThread } from './pod-chat-model'
import {
  POD_PINNED_MAX,
  movePodPin,
  orderPodThreads,
  podDefaultBot,
  podListedBots,
  podNeedsYouElsewhere,
  podNeedsYouInOtherChats,
  podSelectedBot,
  podShowsBotList,
  podNeedsYouTotal,
  podPinnedBots,
  podPlacePin,
  podRelativeTime,
  podWorkingTotal,
  setPodPin,
  togglePodPin
} from './pod-bot-list'

function bot(id: string, extra: Partial<PodBot> = {}): PodBot {
  return {
    id,
    name: id,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt: null,
    avatarColor: null,
    workspaceId: null,
    createdAt: null,
    ...extra
  }
}

describe('podNeedsYouTotal', () => {
  it('sums every bot and ignores negative or fractional counts', () => {
    expect(
      podNeedsYouTotal([
        bot('a', { needsYou: 2 }),
        bot('b', { needsYou: -1 }),
        bot('c', { needsYou: 1.7 })
      ])
    ).toBe(3)
  })
})

describe('podWorkingTotal', () => {
  it('counts the bots with a chat replying', () => {
    expect(
      podWorkingTotal([bot('a', { working: true }), bot('b'), bot('c', { working: true })])
    ).toBe(2)
    expect(podWorkingTotal([])).toBe(0)
  })
})

describe('podNeedsYouElsewhere', () => {
  const bots = [bot('open', { needsYou: 4 }), bot('other', { needsYou: 3 })]
  const counts = new Map([
    ['open:home', 2],
    ['open:other', 2]
  ])

  it('adds item counts across bots and excludes every item in the displayed chat', () => {
    const otherChats = podNeedsYouInOtherChats(counts, 'open:home')
    expect(otherChats).toBe(2)
    expect(podNeedsYouElsewhere(bots, 'open', otherChats)).toBe(5)
    expect(podNeedsYouElsewhere(bots, null, 0)).toBe(7)
  })
})

describe('bot selection after a list refresh', () => {
  it('switches to a valid bot or shows the list if the selection cannot be resolved', () => {
    const remaining = bot('remaining')
    expect(podSelectedBot([remaining], 'deleted', remaining)).toBe(remaining)
    const empty = podSelectedBot([], 'deleted', null)
    expect(empty).toBeNull()
    expect(podShowsBotList(false, empty)).toBe(true)
  })
})

describe('podPinnedBots', () => {
  const bots = [
    bot('old', { lastActiveAt: 1 }),
    bot('new', { lastActiveAt: 30 }),
    bot('mid', { lastActiveAt: 20 }),
    bot('newest', { lastActiveAt: 40 })
  ]
  const ids = (pinned: PodBot[]) => pinned.map((each) => each.id)

  it('holds only the bots the person pinned, in the order they pinned them', () => {
    expect(ids(podPinnedBots(bots, ['old', 'mid']))).toEqual(['old', 'mid'])
    expect(ids(podPinnedBots(bots, ['newest']))).toEqual(['newest'])
  })

  it('is empty with no pins: a recent bot is never promoted onto the stage', () => {
    expect(podPinnedBots(bots, [])).toEqual([])
  })

  it('skips pins of bots the host no longer lists, and a pin saved twice', () => {
    expect(ids(podPinnedBots(bots, ['gone', 'old', 'old']))).toEqual(['old'])
  })

  it('holds more than three pins, up to the cap', () => {
    const many = Array.from({ length: POD_PINNED_MAX + 2 }, (_, index) => bot(`b${index}`))
    expect(podPinnedBots(many, ['b0', 'b1', 'b2', 'b3'])).toHaveLength(4)
    expect(
      podPinnedBots(
        many,
        many.map((each) => each.id)
      )
    ).toHaveLength(POD_PINNED_MAX)
  })
})

describe('podDefaultBot', () => {
  const bots = [bot('old', { lastActiveAt: 1 }), bot('new', { lastActiveAt: 30 })]

  it('is the first pinned bot, else the most recent one, else none', () => {
    expect(podDefaultBot(bots, [bots[0]!])?.id).toBe('old')
    expect(podDefaultBot(bots, [])?.id).toBe('new')
    expect(podDefaultBot([], [])).toBeNull()
  })
})

describe('pinning', () => {
  const full = Array.from({ length: POD_PINNED_MAX }, (_, index) => `p${index}`)

  it('pins at the end and unpins in place', () => {
    expect(togglePodPin(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(togglePodPin(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(setPodPin(['a'], 'a', true)).toEqual(['a'])
    expect(setPodPin(['a'], 'b', false)).toEqual(['a'])
  })

  it('refuses a pin past the cap and keeps every earlier pin', () => {
    expect(togglePodPin(full, 'extra')).toEqual(full)
    expect(togglePodPin(full, 'p0')).toEqual(full.slice(1))
  })

  it('keeps the pin of a bot the host left out while there is room for the new pin', () => {
    const known = new Set(['a', 'c'])
    expect(setPodPin(['a', 'away'], 'c', true, known)).toEqual(['a', 'away', 'c'])
    expect(setPodPin(['a', 'away'], 'unlisted', true, known)).toEqual(['a', 'away'])
  })

  it('drops pins of bots the host no longer lists only to make room on a full stage', () => {
    const listed = new Set([...full.slice(0, POD_PINNED_MAX - 2), 'extra'])
    expect(setPodPin(full, 'extra', true, listed)).toEqual([
      ...full.slice(0, POD_PINNED_MAX - 2),
      'extra'
    ])
    expect(setPodPin(full, 'extra', true, new Set([...full, 'extra']))).toEqual(full)
  })

  it('moves a pin one place earlier or later and stops at the ends', () => {
    expect(movePodPin(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(movePodPin(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c'])
    expect(movePodPin(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(movePodPin(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
    expect(movePodPin(['a', 'b'], 'missing', 1)).toEqual(['a', 'b'])
  })

  it('moves past a pin of a bot that is not on the stage', () => {
    const shown = new Set(['a', 'c'])
    expect(movePodPin(['a', 'gone', 'c'], 'c', -1, shown)).toEqual(['c', 'gone', 'a'])
    expect(movePodPin(['gone', 'a', 'c'], 'a', -1, shown)).toEqual(['gone', 'a', 'c'])
  })
})

describe('podListedBots', () => {
  const bots = [
    bot('pinned', { lastActiveAt: 50, needsYou: 1 }),
    bot('busy', { lastActiveAt: 10, needsYou: 3, name: 'Release Manager' }),
    bot('quiet', { lastActiveAt: 30, preview: 'ＣＨＥＣＫＬＩＳＴ ready' })
  ]
  const pinned = [bots[0]!]

  it('leaves pinned bots out of the plain list', () => {
    expect(
      podListedBots(bots, { filter: 'all', query: '', pinned }).map((each) => each.id)
    ).toEqual(['quiet', 'busy'])
  })

  it('shows only waiting bots under 要確認, most waiting first, pinned included', () => {
    expect(
      podListedBots(bots, { filter: 'needs-you', query: '', pinned }).map((each) => each.id)
    ).toEqual(['busy', 'pinned'])
  })

  it('searches names and previews across every bot, width-insensitively', () => {
    expect(
      podListedBots(bots, { filter: 'all', query: 'checklist', pinned }).map((each) => each.id)
    ).toEqual(['quiet'])
    expect(
      podListedBots(bots, { filter: 'all', query: 'release', pinned }).map((each) => each.id)
    ).toEqual(['busy'])
  })

  it('shows only the bots at work under 実行中, pinned included, newest first', () => {
    const working = [
      bot('pinned', { lastActiveAt: 50, working: true }),
      bot('idle', { lastActiveAt: 40 }),
      bot('busy', { lastActiveAt: 60, working: true })
    ]
    expect(
      podListedBots(working, { filter: 'working', query: '', pinned: [working[0]!] }).map(
        (each) => each.id
      )
    ).toEqual(['busy', 'pinned'])
    expect(
      podListedBots(working, { filter: 'working', query: 'idle', pinned: [] }).map(
        (each) => each.id
      )
    ).toEqual([])
  })

  it('lists every bot, pinned included, on the search screen before a word is typed', () => {
    expect(
      podListedBots(bots, { filter: 'all', query: '', pinned, flat: true }).map((each) => each.id)
    ).toEqual(['pinned', 'quiet', 'busy'])
  })
})

describe('orderPodThreads', () => {
  const thread = (chatId: string, extra: Partial<PodThread>): PodThread => ({
    chatId,
    itemsChatId: chatId,
    title: chatId,
    home: false,
    live: 'idle',
    lastActiveAt: 0,
    preview: null,
    closed: false,
    ...extra
  })

  it('orders Home, needs-you, replying, newest, then closed', () => {
    const ordered = orderPodThreads([
      thread('closed', { closed: true, lastActiveAt: 99 }),
      thread('idle-new', { lastActiveAt: 9 }),
      thread('replying', { live: 'replying' }),
      thread('home', { home: true }),
      thread('waiting', { live: 'needs-you' }),
      thread('idle-old', { lastActiveAt: 1 })
    ])
    expect(ordered.map((each) => each.chatId)).toEqual([
      'home',
      'waiting',
      'replying',
      'idle-new',
      'idle-old',
      'closed'
    ])
  })
})

describe('podRelativeTime', () => {
  const now = new Date(2026, 11, 6, 9, 30).getTime()

  it('shows the clock today, 昨日 yesterday and M/D before that', () => {
    expect(podRelativeTime(new Date(2026, 11, 6, 1, 5).getTime(), now)).toBe('01:05')
    expect(podRelativeTime(new Date(2026, 11, 5, 23, 0).getTime(), now)).toBe('昨日')
    expect(podRelativeTime(new Date(2026, 11, 2, 12, 0).getTime(), now)).toBe('12/2')
    expect(podRelativeTime(null, now)).toBe('')
  })
})

describe('podPlacePin', () => {
  const pins = ['a', 'b', 'c', 'd']

  it('moves a pin to its new place among the pins', () => {
    expect(podPlacePin(pins, 'a', 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(podPlacePin(pins, 'd', 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(podPlacePin(pins, 'b', 99)).toEqual(['a', 'c', 'd', 'b'])
    expect(podPlacePin(pins, 'c', 2)).toEqual(pins)
  })

  it('pins a new bot straight into its place', () => {
    expect(podPlacePin(pins, 'x', 1)).toEqual(['a', 'x', 'b', 'c', 'd'])
    expect(podPlacePin([], 'x', 0)).toEqual(['x'])
    expect(podPlacePin(pins, 'x', 4)).toEqual([...pins, 'x'])
  })

  it('places among the pins on screen, keeping the others where they are', () => {
    // A group is picked: only b and d are on the stage.
    const shown = new Set(['b', 'd'])
    expect(podPlacePin(pins, 'd', 0, shown)).toEqual(['a', 'd', 'c', 'b'])
    expect(podPlacePin(pins, 'b', 1, shown)).toEqual(['a', 'd', 'c', 'b'])
    expect(podPlacePin(pins, 'd', 1, shown)).toEqual(pins)
    expect(podPlacePin(pins, 'x', 1, shown)).toEqual(['a', 'b', 'c', 'x', 'd'])
    expect(podPlacePin(pins, 'x', 2, shown)).toEqual(['a', 'b', 'c', 'd', 'x'])
    expect(podPlacePin(['a'], 'x', 0, new Set(['x']))).toEqual(['a', 'x'])
  })

  it('refuses a pin past the cap, unless pins of bots the host no longer lists make room', () => {
    const full = Array.from({ length: POD_PINNED_MAX }, (_, index) => `p${index}`)
    expect(podPlacePin(full, 'x', 0)).toEqual(full)
    const known = new Set([...full.slice(1), 'x'])
    expect(podPlacePin(full, 'x', 0, undefined, known)).toEqual(['x', ...full.slice(1)])
    expect(podPlacePin(pins, 'gone', 0, undefined, new Set(pins))).toEqual(pins)
  })
})
