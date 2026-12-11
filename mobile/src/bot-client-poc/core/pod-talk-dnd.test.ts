import { describe, expect, it } from 'vitest'
import { POD_PINNED_MAX } from './pod-bot-list'
import { POD_GROUP_OTHER } from './pod-bot-groups'
import type { PodBot } from './pod-chat-model'
import { podCentre, POD_DND_ZONE_MARGIN, type PodPoint } from './pod-dnd'
import { podStageGlyphSize, podStageLayout } from './pod-dnd-stage'
import { podUnpinPlace } from './pod-talk-unpin'
import {
  podTalkDrop,
  podTalkPosition,
  podTalkStageGrowth,
  podTalkStagePlan,
  podTalkZones,
  POD_STAGE_INCOMING,
  type PodTalkDragItem,
  type PodTalkLayout,
  type PodTalkPosition
} from './pod-talk-dnd'

const pins = ['a', 'b', 'c', 'd', 'e']
const tile = 130
// The stage starts at y 100 in the window; its five tiles wrap three, then two.
const stageHeight = 10 + tile + 2 + tile + 12
const layout: PodTalkLayout = {
  scrollY: 0,
  pillsX: 0,
  viewport: { x: 0, y: 100, width: 390, height: 700 },
  pillsRect: { x: 0, y: 56, width: 390, height: 44 },
  pills: [
    { id: 'work', rect: { x: 90, y: 60, width: 70, height: 36 } },
    { id: 'dev', rect: { x: 168, y: 60, width: 90, height: 36 } }
  ],
  stage: {
    rect: { x: 0, y: 100, width: 390, height: stageHeight },
    ids: pins,
    heights: pins.map(() => tile)
  },
  shelf: null,
  sections: [
    { id: 'work', rect: { x: 0, y: 100 + stageHeight, width: 390, height: 200 }, named: true },
    {
      id: POD_GROUP_OTHER,
      rect: { x: 0, y: 300 + stageHeight, width: 390, height: 200 },
      named: true
    }
  ],
  wide: false
}
const grid = podStageLayout(
  390,
  pins.map(() => tile)
).map((rect) => ({ ...rect, y: rect.y + 100 }))
const pin = (botId: string, groupId: string | null = null): PodTalkDragItem => ({
  kind: 'pin',
  botId,
  groupId,
  sectionId: null
})
const row: PodTalkDragItem = { kind: 'row', botId: 'r', groupId: 'work', sectionId: 'work' }

function follow(item: PodTalkDragItem, path: PodPoint[], start: PodTalkPosition, pinTotal = 5) {
  let position = start
  const seen: string[] = []
  for (const point of path) {
    position = podTalkPosition({
      layout,
      scrollY: 0,
      item,
      pointer: point,
      centre: point,
      current: position,
      pinTotal
    })
    const label = JSON.stringify(position.target)
    if (seen[seen.length - 1] !== label) {
      seen.push(label)
    }
  }
  return { position, seen }
}

describe('zones of the talk list', () => {
  it('stacks the pills, the stage and the list without overlap', () => {
    const zones = podTalkZones(layout, 0)
    expect(zones.map((zone) => zone.id)).toEqual(['pills', 'stage', 'list'])
    expect(zones[2]?.rect.y).toBe(100 + stageHeight)
  })

  it('lets the stage scroll off the top, leaving the whole list', () => {
    const zones = podTalkZones(layout, stageHeight + 50)
    expect(zones.map((zone) => zone.id)).toEqual(['pills', 'list'])
    expect(zones[1]?.rect.y).toBe(100)
  })
})

describe('a pin dragged on the stage', () => {
  it('moves along the grid and stays put on the boundary between tiles', () => {
    const start: PodTalkPosition = { zone: 'stage', target: { zone: 'stage', index: 0 } }
    const to = podCentre(grid[4] ?? grid[0]!)
    const path = Array.from({ length: 60 }, (_, step) => ({
      x: podCentre(grid[0]!).x + ((to.x - podCentre(grid[0]!).x) * step) / 59,
      y: podCentre(grid[0]!).y + ((to.y - podCentre(grid[0]!).y) * step) / 59
    }))
    expect(follow(pin('a'), path, start).position.target).toEqual({ zone: 'stage', index: 4 })
    const plan = podTalkStagePlan(layout, pin('a'), { zone: 'stage', index: 4 })
    // The pins after it slide back one place; it stands where e stood.
    expect(plan.slides.get('b')).toEqual({ x: grid[0]!.x - grid[1]!.x, y: 0 })
    expect(plan.slides.get('d')).toEqual({ x: grid[2]!.x - grid[3]!.x, y: grid[2]!.y - grid[3]!.y })
    expect(plan.slot?.x).toBeCloseTo(grid[4]!.x)
  })

  it('is unpinned once it is the zone margin into the list, into the group of that section', () => {
    const start: PodTalkPosition = { zone: 'stage', target: { zone: 'stage', index: 1 } }
    const edge = 100 + stageHeight
    const near = follow(pin('b'), [{ x: 200, y: edge + POD_DND_ZONE_MARGIN - 2 }], start)
    expect(near.position.zone).toBe('stage')
    const over = follow(pin('b'), [{ x: 200, y: edge + POD_DND_ZONE_MARGIN + 30 }], start)
    expect(over.position.target).toEqual({ zone: 'list', sectionId: 'work' })
    expect(podTalkDrop(layout, pin('b'), over.position.target)).toEqual({
      kind: 'unpin',
      botId: 'b',
      groupId: 'work'
    })
    expect(podTalkDrop(layout, pin('b', 'work'), over.position.target)).toEqual({
      kind: 'unpin',
      botId: 'b',
      groupId: undefined
    })
    // The other pins close the gap it left.
    const plan = podTalkStagePlan(layout, pin('b'), over.position.target)
    expect(plan.slides.get('c')?.x).toBeLessThan(0)
    expect(plan.slot).toBeNull()
  })

  it('joins a group on a pill, and stays where it was when dropped back on its own tile', () => {
    const start: PodTalkPosition = { zone: 'stage', target: { zone: 'stage', index: 2 } }
    const onPill = follow(
      pin('c'),
      [
        { x: 200, y: 140 },
        { x: 200, y: 80 }
      ],
      start
    )
    expect(onPill.position.target).toEqual({ zone: 'pill', groupId: 'dev' })
    expect(podTalkDrop(layout, pin('c'), onPill.position.target)).toEqual({
      kind: 'assign',
      botId: 'c',
      groupId: 'dev'
    })
    expect(podTalkDrop(layout, pin('c'), { zone: 'stage', index: 2 })).toBeNull()
  })
})

describe('the group pills under a drag', () => {
  it('follows the pills as their row scrolls under the drag', () => {
    const at = (pillsX: number) =>
      podTalkPosition({
        layout,
        scrollY: 0,
        item: row,
        pointer: { x: 125, y: 78 },
        centre: { x: 125, y: 78 },
        current: { zone: 'pills', target: null },
        pinTotal: 5,
        pillsX
      }).target
    expect(at(0)).toEqual({ zone: 'pill', groupId: 'work' })
    // Scrolled 78dp: "dev" has come under the finger.
    expect(at(78)).toEqual({ zone: 'pill', groupId: 'dev' })
  })
})

describe('a row dragged onto the stage', () => {
  it('opens a slot among the pins and is pinned there', () => {
    const start: PodTalkPosition = { zone: 'list', target: { zone: 'list', sectionId: 'work' } }
    const target = follow(
      row,
      [
        { x: 200, y: 500 },
        { x: 60, y: 180 }
      ],
      start
    ).position.target
    expect(target).toEqual({ zone: 'stage', index: 0 })
    const plan = podTalkStagePlan(layout, row, target)
    expect(plan.slides.get('a')?.x).toBeGreaterThan(0)
    expect(plan.slot).not.toBeNull()
    expect(podTalkDrop(layout, row, target)).toEqual({ kind: 'place-pin', botId: 'r', index: 0 })
  })

  it('opens nothing on a full stage', () => {
    const start: PodTalkPosition = { zone: 'list', target: null }
    const full = follow(row, [{ x: 60, y: 180 }], start, POD_PINNED_MAX)
    expect(full.position.target).toEqual({ zone: 'stage-full' })
    expect(podTalkDrop(layout, row, full.position.target)).toBeNull()
  })

  it('drops onto the shelf when no pin is on screen', () => {
    const empty = { ...layout, stage: null, shelf: { x: 12, y: 108, width: 366, height: 84 } }
    const position = podTalkPosition({
      layout: empty,
      scrollY: 0,
      item: row,
      pointer: { x: 200, y: 150 },
      centre: { x: 200, y: 150 },
      current: { zone: 'list', target: null },
      pinTotal: 0
    })
    expect(position.target).toEqual({ zone: 'stage', index: 0 })
    expect(podTalkStagePlan(empty, row, position.target).slides.size).toBe(0)
  })

  it('names the incoming row in the stage order', () => {
    const plan = podTalkStagePlan(layout, row, { zone: 'stage', index: 5 })
    expect(plan.slides.has(POD_STAGE_INCOMING)).toBe(false)
    expect(plan.slot?.y).toBeGreaterThan(100)
  })
})

describe('a row dragged between groups', () => {
  it('joins the section it lands on, and changes nothing in its own section', () => {
    expect(podTalkDrop(layout, row, { zone: 'list', sectionId: POD_GROUP_OTHER })).toEqual({
      kind: 'assign',
      botId: 'r',
      groupId: null
    })
    expect(podTalkDrop(layout, row, { zone: 'list', sectionId: 'work' })).toBeNull()
    expect(podTalkDrop(layout, row, { zone: 'list', sectionId: null })).toBeNull()
    expect(podTalkDrop(layout, row, { zone: 'pill', groupId: 'work' })).toBeNull()
    expect(podTalkDrop(layout, row, { zone: 'pill', groupId: 'dev' })).toEqual({
      kind: 'assign',
      botId: 'r',
      groupId: 'dev'
    })
  })

  it('needs the margin to leave a section for the next', () => {
    const boundary = 300 + stageHeight
    const start: PodTalkPosition = { zone: 'list', target: { zone: 'list', sectionId: 'work' } }
    const tremble = Array.from({ length: 50 }, (_, step) => ({
      x: 200,
      y: boundary + (step % 2 ? 12 : -12)
    }))
    expect(follow(row, tremble, start).seen).toEqual([
      JSON.stringify({ zone: 'list', sectionId: 'work' })
    ])
  })
})

describe('the stage growing for a drag', () => {
  it('grows by a row when a row from the list needs one, and not when it fits', () => {
    const three = {
      ...layout,
      stage: {
        ...layout.stage!,
        ids: ['a', 'b', 'c'],
        heights: [tile, tile, tile],
        rect: { ...layout.stage!.rect, height: 10 + tile + 12 }
      }
    }
    // Four pins wrap to a second row, and every glyph shrinks a step (72 → 66).
    const step = podStageGlyphSize(3, false) - podStageGlyphSize(4, false)
    expect(podTalkStageGrowth(three, row, { zone: 'stage', index: 1 })).toBe(tile - 2 * step + 2)
    expect(podTalkStageGrowth(layout, row, { zone: 'stage', index: 1 })).toBe(0)
    expect(podTalkStageGrowth(three, row, { zone: 'list', sectionId: 'work' })).toBe(0)
  })

  it('shrinks by the row a pin taken off empties, and by the whole stage for the last pin', () => {
    const four = {
      ...layout,
      stage: { ...layout.stage!, ids: ['a', 'b', 'c', 'd'], heights: [tile, tile, tile, tile] }
    }
    // Three pins fit one row; their glyphs grow a step back (66 → 72).
    const step = podStageGlyphSize(3, false) - podStageGlyphSize(4, false)
    expect(podTalkStageGrowth(four, pin('d'), { zone: 'list', sectionId: null })).toBe(
      -(tile + 2) + step
    )
    const one = {
      ...layout,
      stage: {
        ...layout.stage!,
        ids: ['a'],
        heights: [tile],
        rect: { ...layout.stage!.rect, height: 152 }
      }
    }
    expect(podTalkStageGrowth(one, pin('a'), { zone: 'list', sectionId: null })).toBe(-152)
  })

  it.each([
    { wide: false, resized: 124, growth: 148 },
    { wide: true, resized: 122, growth: 146 }
  ])('uses a measured fourth tile at its final height ($wide)', ({ wide, resized, growth }) => {
    const measured = {
      ...layout,
      wide,
      incomingHeight: 152,
      stage: {
        rect: { ...layout.stage!.rect, height: 152 },
        ids: ['a', 'b', 'c'],
        heights: [130, 130, 130]
      }
    }
    const target = { zone: 'stage', index: 3 } as const
    expect(podTalkStagePlan(measured, row, target).slot).toMatchObject({
      y: 10 + resized + 2,
      height: 152
    })
    expect(podTalkStageGrowth(measured, row, target)).toBe(growth)
  })

  it('moves the list zone and its sections down by the growth', () => {
    const edge = 100 + stageHeight
    const at = (growth: number) =>
      podTalkPosition({
        layout,
        scrollY: 0,
        item: row,
        pointer: { x: 200, y: edge + 30 },
        centre: { x: 200, y: edge + 30 },
        current: { zone: 'stage', target: { zone: 'stage', index: 0 } },
        pinTotal: 5,
        growth
      }).zone
    expect(at(0)).toBe('list')
    expect(at(140)).toBe('stage')
  })
})

describe('where an unpinned bot shows up in the list', () => {
  const bots: PodBot[] = ['a', 'b', 'c', 'x', 'y'].map((id, index) => ({
    id,
    name: id,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt: 1000 - index,
    avatarColor: null,
    workspaceId: null,
    createdAt: null
  }))
  const input = {
    bots,
    pinned: bots.slice(0, 3),
    groups: {
      groups: [{ id: 'work', name: '仕事' }],
      memberOf: new Map([['x', 'work']]),
      collapsed: []
    },
    groupId: null,
    filter: 'all' as const,
    query: '',
    searchOpen: false
  }

  it('opens its gap where its row will stand, in the group it was dropped into', () => {
    // b is newer than y: it lands before y in その他.
    expect(podUnpinPlace(input, { kind: 'unpin', botId: 'b', groupId: undefined })).toEqual({
      sectionId: POD_GROUP_OTHER,
      beforeId: 'y'
    })
    // Dropped on 仕事: it lands before x, at the top of that section.
    expect(podUnpinPlace(input, { kind: 'unpin', botId: 'b', groupId: 'work' })).toEqual({
      sectionId: 'work',
      beforeId: 'x'
    })
    expect(podUnpinPlace(input, { kind: 'assign', botId: 'b', groupId: 'work' })).toBeNull()
  })

  it('opens nothing in a folded section', () => {
    const folded = { ...input, groups: { ...input.groups, collapsed: ['work'] } }
    expect(podUnpinPlace(folded, { kind: 'unpin', botId: 'b', groupId: 'work' })).toBeNull()
  })
})
