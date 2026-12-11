import { describe, expect, it } from 'vitest'
import type { PodBot } from './pod-chat-model'
import { podNewChatFaces, podNewChatPicks, podNewFaceLayout } from './pod-new-menu'

function bot(id: string, lastActiveAt: number | null, name = id): PodBot {
  return {
    id,
    name,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt,
    avatarColor: null,
    workspaceId: null,
    createdAt: null
  }
}

// Twelve bots, b1 the oldest activity and b12 the newest; b0 never active.
const bots = [
  bot('b0', null),
  ...Array.from({ length: 12 }, (_, index) => bot(`b${index + 1}`, (index + 1) * 1000))
]
const ids = (faces: ReturnType<typeof podNewChatFaces>) =>
  faces.faces.map((face) => `${face.bot.id}${face.pinned ? '*' : ''}`)

describe('podNewChatFaces', () => {
  it('fills the row with the most recent bots when nothing is pinned', () => {
    const row = podNewChatFaces(bots, [])
    expect(ids(row)).toEqual(['b12', 'b11', 'b10', 'b9', 'b8', 'b7', 'b6', 'b5'])
    expect(row.more).toBe(true)
  })

  it('puts pins first in the person’s order, then the most recent others, eight in all', () => {
    expect(ids(podNewChatFaces(bots, ['b3']))).toEqual([
      'b3*',
      'b12',
      'b11',
      'b10',
      'b9',
      'b8',
      'b7',
      'b6'
    ])
    const eight = ['b2', 'b0', 'b4', 'b1', 'b6', 'b3', 'b5', 'b7']
    expect(ids(podNewChatFaces(bots, eight))).toEqual(eight.map((id) => `${id}*`))
  })

  it('shows all nine pins, and skips pins of bots the host no longer lists', () => {
    const nine = ['b9', 'b8', 'b7', 'b6', 'b5', 'b4', 'b3', 'b2', 'b1']
    const row = podNewChatFaces(bots, nine)
    expect(ids(row)).toEqual(nine.map((id) => `${id}*`))
    expect(row.more).toBe(true)
    expect(ids(podNewChatFaces(bots, ['gone', 'b1']))).toEqual([
      'b1*',
      'b12',
      'b11',
      'b10',
      'b9',
      'b8',
      'b7',
      'b6'
    ])
  })

  it('needs no すべての Bot tile when every bot is in the row', () => {
    const few = bots.slice(0, 4)
    const row = podNewChatFaces(few, ['b2'])
    expect(ids(row)).toEqual(['b2*', 'b3', 'b1', 'b0'])
    expect(row.more).toBe(false)
    expect(podNewChatFaces([], ['b2'])).toEqual({ faces: [], more: false })
  })
})

describe('podNewChatPicks', () => {
  const named = [
    bot('a', 3, 'Release Manager'),
    bot('b', 9, 'ｒｅｌｅａｓｅ ノート'),
    bot('c', 5, 'Design Review'),
    bot('d', 1, 'Research')
  ]

  it('lists pins once, in their order, then the others newest first', () => {
    expect(podNewChatPicks(named, ['d', 'a', 'gone'], '')).toEqual({
      pinned: [named[3], named[0]],
      recent: [named[1], named[2]]
    })
  })

  it('matches names the way the list’s search does (width and case folded)', () => {
    const picks = podNewChatPicks(named, ['a'], '  RELEASE ')
    expect(picks.pinned.map((each) => each.id)).toEqual(['a'])
    expect(picks.recent.map((each) => each.id)).toEqual(['b'])
    expect(podNewChatPicks(named, ['a'], 'nothing')).toEqual({ pinned: [], recent: [] })
  })
})

describe('podNewFaceLayout', () => {
  it('leaves half a tile at the edge when the row scrolls, and stays put when it fits', () => {
    // A 390 phone's sheet body, a 320 phone's, and a Fold's centred card.
    expect(podNewFaceLayout(364, 9)).toEqual({ width: 80.8, scrolls: true, showAll: true })
    expect(podNewFaceLayout(294, 9)).toEqual({ width: 84, scrolls: true, showAll: true })
    expect(podNewFaceLayout(414, 9)).toEqual({ width: 75.2, scrolls: true, showAll: true })
    expect(podNewFaceLayout(364, 4)).toEqual({ width: 80.8, scrolls: false, showAll: false })
    expect(podNewFaceLayout(120, 3).width).toBe(64)
  })
})

it('shows the all-Bots tile when five faces overflow the sheet or the row omitted Bots', () => {
  expect(podNewFaceLayout(294, 5).showAll).toBe(true)
  expect(podNewFaceLayout(364, 5).showAll).toBe(true)
  expect(podNewFaceLayout(414, 5).showAll).toBe(false)
  expect(podNewFaceLayout(414, 5, true).showAll).toBe(true)
})
