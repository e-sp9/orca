import { describe, expect, it } from 'vitest'
import type { PodBot, PodThread } from './pod-chat-model'
import { POD_GLYPH_MIN_CONTRAST, podContrastRatio, podGlyphColors } from './pod-glyph-contrast'
import {
  POD_GLYPH_PALETTE,
  POD_PINNED_MAX,
  orderPodThreads,
  podGlyphAssignments,
  podGlyphFor,
  podListedBots,
  podNeedsYouElsewhere,
  podNeedsYouTotal,
  podPinnedBots,
  podRelativeTime,
  podWorkingTotal,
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
  const bots = [bot('open', { needsYou: 2 }), bot('b', { needsYou: 1 }), bot('c', { needsYou: 3 })]
  const thread = (chatId: string, extra: Partial<PodThread> = {}): PodThread => ({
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

  it('leaves the open bot’s own count out', () => {
    expect(podNeedsYouElsewhere(bots, 'open')).toBe(4)
    expect(podNeedsYouElsewhere(bots, null)).toBe(6)
    expect(podNeedsYouElsewhere([bot('open', { needsYou: 2 })], 'open')).toBe(0)
  })

  it('adds the open bot’s other chats that wait, but not the open chat or a closed one', () => {
    const threads = [
      thread('open:home', { live: 'needs-you' }),
      thread('open:t2', { live: 'needs-you' }),
      thread('open:t3', { live: 'replying' }),
      thread('open:t4', { live: 'needs-you', closed: true })
    ]
    expect(podNeedsYouElsewhere(bots, 'open', threads, 'open:home')).toBe(5)
    expect(podNeedsYouElsewhere(bots, 'open', threads, 'open:t3')).toBe(6)
  })
})

describe('POD_GLYPH_PALETTE', () => {
  it('stands off every surface a glyph sits on, so no palette glyph flips to ink', () => {
    expect(new Set(POD_GLYPH_PALETTE).size).toBe(POD_GLYPH_PALETTE.length)
    // Canvas, sidebar, selected row and floating pill, in Light and in Dark.
    const surfaces = ['#FFFFFF', '#F7F7F7', '#EAEAEA', '#141414', '#0F0F10', '#2A2A2E', '#202022']
    for (const color of POD_GLYPH_PALETTE) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/)
      for (const surface of surfaces) {
        expect(podContrastRatio(color, surface)!).toBeGreaterThanOrEqual(POD_GLYPH_MIN_CONTRAST)
        expect(podGlyphColors(color, surface).fill).toBe(color)
      }
      // On the two plain canvases every colour is well clear of the flip.
      expect(podContrastRatio(color, '#FFFFFF')!).toBeGreaterThanOrEqual(2)
      expect(podContrastRatio(color, '#141414')!).toBeGreaterThanOrEqual(2)
    }
  })

  it('still flips a colour lost in its canvas', () => {
    expect(podGlyphColors('#141414', '#2A2A2E').fill).not.toBe('#141414')
    expect(podGlyphColors('#1C1C1E', '#141414').fill).not.toBe('#1C1C1E')
    expect(podGlyphColors('#F4F4F4', '#EAEAEA').fill).not.toBe('#F4F4F4')
  })
})

describe('podPinnedBots', () => {
  const bots = [
    bot('old', { lastActiveAt: 1 }),
    bot('new', { lastActiveAt: 30 }),
    bot('mid', { lastActiveAt: 20 }),
    bot('newest', { lastActiveAt: 40 })
  ]

  it('keeps explicit pins first, in the order the person pinned them', () => {
    expect(podPinnedBots(bots, ['old', 'mid']).map((each) => each.id)).toEqual([
      'old',
      'mid',
      'newest'
    ])
  })

  it('fills an empty pin row with the three most recent bots', () => {
    expect(podPinnedBots(bots, []).map((each) => each.id)).toEqual(['newest', 'new', 'mid'])
  })

  it('drops pins of bots the host no longer lists', () => {
    expect(podPinnedBots(bots, ['gone', 'old']).map((each) => each.id)[0]).toBe('old')
  })
})

describe('togglePodPin', () => {
  it('unpins a pinned bot', () => {
    expect(togglePodPin(['a', 'b'], 'a')).toEqual(['b'])
  })

  it('drops the oldest pin when a fourth is added', () => {
    expect(togglePodPin(['a', 'b', 'c'], 'd')).toEqual(['b', 'c', 'd'])
    expect(togglePodPin(['a', 'b', 'c'], 'd')).toHaveLength(POD_PINNED_MAX)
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

describe('podGlyphFor', () => {
  it('gives a bot the same glyph every time', () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: null })).toEqual(
      podGlyphFor({ id: 'abc', avatarColor: null })
    )
  })

  it("uses the host's hex colour and ignores anything else", () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: '#123456' }).color).toBe('#123456')
    expect(podGlyphFor({ id: 'abc', avatarColor: 'blue' }).color).toMatch(/^#[0-9a-f]{6}$/i)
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

describe('podGlyphAssignments', () => {
  const nine = Array.from({ length: 9 }, (_, index) => bot(`bot-${index}`, { createdAt: index }))

  it('gives nine bots nine different shapes and different palette colours', () => {
    const glyphs = podGlyphAssignments(nine)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.shape)).size).toBe(9)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.color)).size).toBe(9)
  })

  it('keeps the older bots glyphs when a newer bot arrives', () => {
    const before = podGlyphAssignments(nine.slice(0, 5))
    const after = podGlyphAssignments([...nine.slice(0, 5), bot('newcomer', { createdAt: 99 })])
    for (const [id, glyph] of before) {
      expect(after.get(id)).toEqual(glyph)
    }
    const shapes = new Set([...before.values()].map((glyph) => glyph.shape))
    expect(shapes.has(after.get('newcomer')!.shape)).toBe(false)
  })

  it('keeps a hex colour the host chose', () => {
    expect(podGlyphAssignments([bot('a', { avatarColor: '#123456' })]).get('a')?.color).toBe(
      '#123456'
    )
  })
})
