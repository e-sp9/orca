import { describe, expect, it } from 'vitest'
import {
  POD_DND_CORE,
  POD_DND_EDGE,
  POD_DND_SCROLL_MAX,
  POD_DND_ZONE_MARGIN,
  podAutoScrollStep,
  podAutoScrollVelocity,
  podInCore,
  podInserted,
  podMoved,
  podOverIndex,
  podSequence,
  podSlides,
  podZoneAt,
  type PodAxis,
  type PodPoint,
  type PodRect
} from './pod-dnd'
import {
  podStageGlyphSize,
  podStageHeightsFor,
  podStageLayout,
  podStageTypicalHeight
} from './pod-dnd-stage'

/** Rows of a vertical list, 72dp tall, one under another. */
const rows: PodRect[] = [0, 1, 2, 3].map((index) => ({
  x: 0,
  y: index * 72,
  width: 360,
  height: 72
}))

/** Follows a centre along `path`, counting every change of slot. */
function walk(
  slots: readonly PodRect[],
  start: number,
  path: readonly PodPoint[],
  axis: PodAxis = 'xy'
) {
  let over: number | null = start
  const changes: number[] = []
  for (const point of path) {
    const next = podOverIndex(slots, over, point, axis)
    if (next !== over) {
      changes.push(next ?? -1)
    }
    over = next
  }
  return { over, changes }
}

function line(from: PodPoint, to: PodPoint, steps: number): PodPoint[] {
  return Array.from({ length: steps + 1 }, (_, step) => ({
    x: from.x + ((to.x - from.x) * step) / steps,
    y: from.y + ((to.y - from.y) * step) / steps
  }))
}

describe('slot cores', () => {
  it('takes the next row 15% past the line between rows, not at the line', () => {
    const core = (72 / 2) * POD_DND_CORE
    expect(podOverIndex(rows, 0, { x: 180, y: 72 + 1 }, 'y')).toBe(0)
    expect(podOverIndex(rows, 0, { x: 180, y: 108 - core - 0.5 }, 'y')).toBe(0)
    expect(podOverIndex(rows, 0, { x: 180, y: 108 - core + 0.5 }, 'y')).toBe(1)
    // 15% of a row past the line.
    expect(108 - core - 72).toBeCloseTo(72 * 0.15)
  })

  it('never swaps back and forth while a finger rests on a boundary', () => {
    // Swapped into row 1, then the finger trembles 6dp either side of the line.
    const tremble = Array.from({ length: 200 }, (_, step) => ({
      x: 180,
      y: 72 + (step % 2 === 0 ? 6 : -6)
    }))
    expect(walk(rows, 1, tremble, 'y').changes).toEqual([])
    expect(walk(rows, 0, tremble, 'y').changes).toEqual([])
  })

  it('swaps exactly once per row on a slow drag down and back up', () => {
    const down = walk(rows, 0, line({ x: 180, y: 36 }, { x: 180, y: 252 }, 400), 'y')
    expect(down.changes).toEqual([1, 2, 3])
    const up = walk(rows, 3, line({ x: 180, y: 252 }, { x: 180, y: 36 }, 400), 'y')
    expect(up.changes).toEqual([2, 1, 0])
  })

  it('looks only along the list, so a sideways wobble changes nothing', () => {
    expect(podOverIndex(rows, 0, { x: 900, y: 180 }, 'y')).toBe(2)
    expect(podOverIndex(rows, 0, { x: 900, y: 180 }, 'xy')).toBe(0)
  })

  it('keeps its slot past the ends and between cores', () => {
    expect(podOverIndex(rows, 3, { x: 180, y: 900 }, 'y')).toBe(3)
    expect(podOverIndex(rows, 0, { x: 180, y: -200 }, 'y')).toBe(0)
  })

  it('takes the nearest slot when it comes in from another zone', () => {
    expect(podOverIndex(rows, null, { x: 180, y: 150 }, 'y')).toBe(2)
    expect(podOverIndex(rows, null, { x: 180, y: 9999 }, 'y')).toBe(3)
    expect(podOverIndex([], null, { x: 0, y: 0 })).toBeNull()
  })

  it('needs both axes inside the core on a grid', () => {
    const tile = { x: 0, y: 0, width: 120, height: 140 }
    expect(podInCore(tile, { x: 60 + 41, y: 70 })).toBe(true)
    expect(podInCore(tile, { x: 60 + 43, y: 70 })).toBe(false)
    expect(podInCore(tile, { x: 60, y: 70 + 50 })).toBe(false)
    expect(podInCore(tile, { x: 60 + 43, y: 70 }, 'y')).toBe(true)
  })
})

describe('the pinned stage grid', () => {
  const heights = (count: number) => Array.from({ length: count }, () => 130)

  it('centres one, shares a row between two and wraps three to a row', () => {
    const [one] = podStageLayout(390, heights(1))
    expect(one?.width).toBeCloseTo(370 * 0.62)
    expect(podStageLayout(840, heights(1))[0]?.width).toBe(240)
    expect((one?.x ?? 0) + (one?.width ?? 0) / 2).toBeCloseTo(195)
    const two = podStageLayout(390, heights(2))
    expect(two.map((rect) => rect.y)).toEqual([10, 10])
    expect(two[0]?.width).toBeCloseTo(370 * 0.44)
    const seven = podStageLayout(390, heights(7))
    expect(seven.map((rect) => rect.y)).toEqual([10, 10, 10, 142, 142, 142, 274])
    // The last row's single tile stands in the middle.
    expect((seven[6]?.x ?? 0) + (seven[6]?.width ?? 0) / 2).toBeCloseTo(195)
  })

  it('makes each row as tall as its tallest tile', () => {
    const rects = podStageLayout(390, [120, 150, 120, 120])
    expect(rects.map((rect) => rect.height)).toEqual([150, 150, 150, 120])
    expect(rects[3]?.y).toBe(10 + 150 + 2)
  })

  it('fits more columns only where the widest column leaves room', () => {
    expect(new Set(podStageLayout(1000, heights(6)).map((rect) => rect.y)).size).toBe(2)
    expect(podStageLayout(0, [])).toEqual([])
  })

  it('swaps only inside a tile’s core on a diagonal, sideways and straight drag', () => {
    const grid = podStageLayout(390, heights(6))
    const centre = (index: number) => {
      const rect = grid[index]
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : { x: 0, y: 0 }
    }
    expect(walk(grid, 0, line(centre(0), centre(4), 300)).over).toBe(4)
    expect(walk(grid, 0, line(centre(0), centre(2), 300)).changes).toEqual([1, 2])
    expect(walk(grid, 1, line(centre(1), centre(4), 300)).changes).toEqual([4])
    // Trembling on the corner where four tiles meet changes nothing.
    const corner = { x: (grid[0]?.x ?? 0) + (grid[0]?.width ?? 0), y: 142 }
    const tremble = Array.from({ length: 120 }, (_, step) => ({
      x: corner.x + (step % 2 ? 8 : -8),
      y: corner.y + (step % 3 ? 8 : -8)
    }))
    expect(walk(grid, 0, tremble).changes).toEqual([])
  })

  it('grows and shrinks each tile with the glyph as the count changes', () => {
    expect(podStageHeightsFor([130, 140], 2, 3, false)).toEqual([
      130 + podStageGlyphSize(3, false) - podStageGlyphSize(2, false),
      140 + podStageGlyphSize(3, false) - podStageGlyphSize(2, false)
    ])
    expect(podStageTypicalHeight([120, 160, 130], 99)).toBe(130)
    expect(podStageTypicalHeight([], 99)).toBe(99)
  })
})

describe('zones', () => {
  const stage = { id: 'stage' as const, rect: { x: 0, y: 0, width: 390, height: 300 } }
  const list = { id: 'list' as const, rect: { x: 0, y: 300, width: 390, height: 500 } }
  const zones = [stage, list]

  it('leaves a zone only once it is the margin past its edge', () => {
    expect(podZoneAt(zones, 'stage', { x: 100, y: 300 + POD_DND_ZONE_MARGIN - 1 })).toBe('stage')
    expect(podZoneAt(zones, 'stage', { x: 100, y: 300 + POD_DND_ZONE_MARGIN + 1 })).toBe('list')
    expect(podZoneAt(zones, 'list', { x: 100, y: 300 - POD_DND_ZONE_MARGIN + 1 })).toBe('list')
    expect(podZoneAt(zones, 'list', { x: 100, y: 300 - POD_DND_ZONE_MARGIN - 1 })).toBe('stage')
  })

  it('never flickers between zones while a drag trembles on their boundary', () => {
    let zone: 'stage' | 'list' | null = 'stage'
    let changes = 0
    for (let step = 0; step < 300; step += 1) {
      const next: 'stage' | 'list' | null = podZoneAt(zones, zone, {
        x: 100,
        y: 300 + (step % 2 ? 15 : -15)
      })
      changes += next === zone ? 0 : 1
      zone = next
    }
    expect(changes).toBe(0)
  })

  it('enters a zone at its edge from nowhere, and is in none far outside', () => {
    expect(podZoneAt(zones, null, { x: 100, y: 1 })).toBe('stage')
    expect(podZoneAt(zones, 'list', { x: 100, y: 2000 })).toBeNull()
    expect(POD_DND_ZONE_MARGIN).toBeGreaterThanOrEqual(16)
    expect(POD_DND_ZONE_MARGIN).toBeLessThanOrEqual(20)
  })
})

describe('order and slides', () => {
  it('moves and inserts items', () => {
    expect(podMoved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(podMoved(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(podMoved(['a', 'b'], 5, 0)).toEqual(['a', 'b'])
    expect(podInserted(['a', 'b'], 'x', 1)).toEqual(['a', 'x', 'b'])
    expect(podInserted(['a', 'b'], 'x', 99)).toEqual(['a', 'b', 'x'])
  })

  it('slides each item from its slot to the slot of its new place', () => {
    const own = new Map(rows.map((rect, index) => [`r${index}`, rect]))
    const slides = podSlides(own, ['r1', 'r2', 'r0', 'r3'], rows)
    expect(slides.get('r0')).toEqual({ x: 0, y: 144 })
    expect(slides.get('r1')).toEqual({ x: 0, y: -72 })
    expect(slides.get('r3')).toEqual({ x: 0, y: 0 })
    // An item that left the order stays where it is.
    expect(podSlides(own, ['r1'], rows).get('r2')).toEqual({ x: 0, y: 0 })
  })

  it('lays out items of different sizes one after another', () => {
    expect(podSequence([60, 90, 40], 12, 8)).toEqual([12, 80, 178])
  })
})

describe('edge scroll', () => {
  it('scrolls nothing in the middle and faster the closer to an edge', () => {
    expect(podAutoScrollVelocity(400, 100, 800)).toBe(0)
    const near = podAutoScrollVelocity(800 - 10, 100, 800)
    const far = podAutoScrollVelocity(800 - 40, 100, 800)
    expect(near).toBeGreaterThan(far)
    expect(far).toBeGreaterThan(0)
    expect(podAutoScrollVelocity(100 + 10, 100, 800)).toBeLessThan(0)
    expect(podAutoScrollVelocity(100 + POD_DND_EDGE, 100, 800)).toBe(0)
    expect(podAutoScrollVelocity(900, 100, 800)).toBe(POD_DND_SCROLL_MAX)
    expect(podAutoScrollVelocity(0, 100, 800)).toBe(-POD_DND_SCROLL_MAX)
  })

  it('starts gently at the band’s inner edge', () => {
    expect(podAutoScrollVelocity(800 - POD_DND_EDGE + 1, 100, 800)).toBeLessThan(0.01)
  })

  it('shares a short list between its two bands', () => {
    expect(podAutoScrollVelocity(150, 100, 220)).toBe(0)
    expect(podAutoScrollVelocity(105, 100, 220)).toBeLessThan(0)
  })

  it('keeps the offset inside the content', () => {
    expect(podAutoScrollStep(100, 1, 16, 400)).toBe(116)
    expect(podAutoScrollStep(5, -1, 16, 400)).toBe(0)
    expect(podAutoScrollStep(395, 1, 16, 400)).toBe(400)
    expect(podAutoScrollStep(0, 1, 16, -20)).toBe(0)
  })
})
