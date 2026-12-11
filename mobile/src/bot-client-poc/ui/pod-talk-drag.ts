// The talk list drag's pieces that need no React: what a drag carries, reading the list's layout
// when a drag lifts, the floating copy as it starts, where it lands and the landing itself.
import { Animated, Easing } from 'react-native'
import {
  POD_DND_LAND_MS,
  POD_DND_LIFT_SCALE,
  POD_DND_SPRING,
  podAutoScrollVelocity,
  type PodPoint,
  type PodRect
} from '../core/pod-dnd'
import type { PodPointerKind } from '../core/pod-dnd-sensor'
import { POD_STAGE_PAD_TOP, podStageLayout, podStageTypicalHeight } from '../core/pod-dnd-stage'
import {
  podTalkDrop,
  podTalkStageGrowth,
  podTalkStagePlan,
  podTalkStageRect,
  type PodTalkDragItem,
  type PodTalkDrop,
  type PodTalkLayout,
  type PodTalkPosition,
  type PodTalkTarget,
  type PodTalkZoneId
} from '../core/pod-talk-dnd'
import type { PodView } from './PodOverlay'
import { POD_NATIVE_DRIVER, podMeasure, podSlideAll, type PodViewRegistry } from './pod-dnd-measure'

export type PodTalkDragView = {
  item: PodTalkDragItem
  zone: PodTalkZoneId | null
  target: PodTalkTarget | null
  /** What letting go now would do; null when nothing. */
  drop: PodTalkDrop | null
  /** Each pin's slide on the stage. */
  slides: ReadonlyMap<string, Animated.ValueXY>
  /** The dragged pin's (or the incoming row's) slot on the stage, relative to the stage. */
  slot: PodRect | null
  size: { width: number; height: number }
  /** A row shown as a tile over the stage: the tile's size. */
  tile: { width: number; height: number }
  /** Where the finger holds the dragged box, from its top left. */
  grab: PodPoint
  /** The floating copy's top left in the list pane. */
  position: Animated.ValueXY
  pop: Animated.Value
  /** 1 while a row shows as a tile over the stage. */
  morph: Animated.Value
  /** 1 while it shows as a small chip over the group pills. */
  chip: Animated.Value
  /** How much taller the stage stands for this drag (a spacer under it; negative shrinks it). */
  growth: Animated.Value
  /** 1 once a row that is being pinned has folded away from the list (during the landing). */
  collapse: Animated.Value
  /** 1 once the list has opened the gap where an unpinned bot's row will show (the landing). */
  expand: Animated.Value
  /** A row's height in the list, for that gap. */
  rowHeight: number
  fade: Animated.Value
  landing: boolean
}

export type PodTalkSession = {
  view: PodTalkDragView
  layout: PodTalkLayout | null
  pane: PodRect
  source: PodRect
  pointer: PodPoint
  position: PodTalkPosition
  running: { count: number }
  stopScroll: (() => void) | null
  velocity: number
  /** What the edge scroll moves: the list, or the group pills' row. */
  edge: 'list' | 'strip'
  /** How much the stage has grown for this drag (it grows, and only shrinks back on the drop). */
  grown: number
}

/** The shelf a row drops on to pin it when no pin is on screen, relative to the list's top. */
export const POD_SHELF = { inset: 12, top: 8, height: 84 } as const

export type PodTalkLayoutRead = Promise<PodTalkLayout | null>

export type PodTalkViews = {
  viewport: { current: PodView | null }
  stage: { current: PodView | null }
  pillsRow: { current: PodView | null }
  tiles: PodViewRegistry
  rows: PodViewRegistry
  sections: PodViewRegistry
  pills: PodViewRegistry
}

/** The list as it stands now: the stage and its tiles, the sections, the pills, the shelf. */
export async function podReadTalkLayout(
  views: PodTalkViews,
  stageIds: readonly string[],
  wide: boolean,
  scrolled: { y: number; pillsX: number }
): Promise<PodTalkLayout | null> {
  const [viewport, stage, pillsRect, tiles, sections, pills, row] = await Promise.all([
    podMeasure(views.viewport.current),
    podMeasure(views.stage.current),
    podMeasure(views.pillsRow.current),
    views.tiles.measureAll(stageIds),
    views.sections.measureAll(),
    views.pills.measureAll(),
    podMeasure(views.rows.nodes.values().next().value)
  ])
  if (!viewport) {
    return null
  }
  const ids = stageIds.filter((id) => tiles.has(id))
  const staged = stage && ids.length > 0
  return {
    scrollY: scrolled.y,
    pillsX: scrolled.pillsX,
    viewport,
    pillsRect,
    pills: [...pills].map(([id, rect]) => ({ id, rect })),
    stage: staged
      ? { rect: stage, ids, heights: ids.map((id) => tiles.get(id)?.height ?? 0) }
      : null,
    shelf: staged
      ? null
      : {
          x: viewport.x + POD_SHELF.inset,
          y: viewport.y + POD_SHELF.top,
          width: viewport.width - 2 * POD_SHELF.inset,
          height: POD_SHELF.height
        },
    sections: [...sections].map(([id, rect]) => ({ id, rect, named: id !== 'all' })),
    rowHeight: row?.height,
    wide
  }
}

/** The floating copy as a drag starts: where the item was, raised under the finger. */
export function podNewTalkDrag(input: {
  item: PodTalkDragItem
  point: PodPoint
  kind: PodPointerKind
  pane: PodRect
  source: PodRect
  stageIds: readonly string[]
}): PodTalkDragView {
  const { item, point, pane, source, stageIds } = input
  return {
    item,
    zone: item.kind === 'pin' ? 'stage' : 'list',
    target:
      item.kind === 'pin'
        ? { zone: 'stage', index: Math.max(0, stageIds.indexOf(item.botId)) }
        : { zone: 'list', sectionId: item.sectionId },
    drop: null,
    slides: new Map(stageIds.map((id) => [id, new Animated.ValueXY()])),
    slot: null,
    size: { width: source.width, height: source.height },
    tile: { width: 120, height: 150 },
    grab: { x: point.x - source.x, y: point.y - source.y },
    position: new Animated.ValueXY({ x: source.x - pane.x, y: source.y - pane.y }),
    pop: new Animated.Value(input.kind === 'mouse' ? 1 : POD_DND_LIFT_SCALE),
    morph: new Animated.Value(0),
    chip: new Animated.Value(0),
    growth: new Animated.Value(0),
    collapse: new Animated.Value(0),
    expand: new Animated.Value(0),
    rowHeight: 72,
    fade: new Animated.Value(1),
    landing: false
  }
}

/** Where the floating copy lands for `drop`, in the pane; null fades it out where it is. */
export function podTalkLanding(
  current: PodTalkSession,
  drop: PodTalkDrop | null,
  scrollY: number
): PodPoint | null {
  const { layout, view, pane, source } = current
  const scrolled = layout ? layout.scrollY - scrollY : 0
  if (drop === null) {
    return { x: source.x - pane.x, y: source.y + scrolled - pane.y }
  }
  if (drop.kind !== 'place-pin' || !layout) {
    return null
  }
  const stage = podTalkStageRect(layout, scrollY)
  const slot =
    stage && view.slot
      ? { x: stage.x + view.slot.x, y: stage.y + view.slot.y }
      : layout.shelf
        ? podFirstPinSlot(layout, view, scrollY)
        : null
  if (!slot) {
    return null
  }
  // A row lands as its tile, which sits around the finger inside the floating copy.
  const inner =
    view.item.kind === 'row'
      ? { x: view.grab.x - view.tile.width / 2, y: view.grab.y - view.tile.height / 2 }
      : { x: 0, y: 0 }
  return { x: slot.x - inner.x - pane.x, y: slot.y - inner.y - pane.y }
}

/**
 * What the edge scroll moves and how fast: the group pills' row sideways while the drag is over
 * the pills, the list up and down while it is over the stage or the list, nothing elsewhere.
 */
export function podTalkEdge(
  current: PodTalkSession,
  dockHeight: number
): { kind: 'list' | 'strip'; velocity: number } {
  const { layout, position, pointer } = current
  if (layout && position.zone === 'pills' && layout.pillsRect) {
    const { x, width } = layout.pillsRect
    return { kind: 'strip', velocity: podAutoScrollVelocity(pointer.x, x, x + width) }
  }
  if (!layout || (position.zone !== 'list' && position.zone !== 'stage')) {
    return { kind: 'list', velocity: 0 }
  }
  const top = layout.shelf ? layout.shelf.y + layout.shelf.height : layout.viewport.y
  const bottom = layout.viewport.y + layout.viewport.height - dockHeight
  return { kind: 'list', velocity: podAutoScrollVelocity(pointer.y, top, bottom) }
}

const morphSpring = (value: Animated.Value, on: boolean) =>
  Animated.spring(value, {
    toValue: on ? 1 : 0,
    stiffness: 420,
    damping: 34,
    mass: 0.8,
    useNativeDriver: POD_NATIVE_DRIVER
  }).start()

/**
 * Shows the drag at `next`: the pins slide to their places, a row over the stage shows as the
 * tile it would become, anything over the pills shrinks to a chip under the finger (so the pills
 * stay in sight), and the stage grows when the drag needs another row on it. It stays grown until
 * the drop, so the list under it never moves back and forth under the finger.
 */
export function podTalkReplan(current: PodTalkSession, next: PodTalkPosition): PodTalkDragView {
  const { layout, view } = current
  if (!layout) {
    return view
  }
  const plan = podTalkStagePlan(layout, view.item, next.target)
  podSlideAll(view.slides, plan.slides, current.running)
  morphSpring(view.morph, view.item.kind === 'row' && next.zone === 'stage')
  morphSpring(view.chip, next.zone === 'pills')
  const needed = podTalkStageGrowth(layout, view.item, next.target)
  if (needed > current.grown) {
    current.grown = needed
    Animated.spring(view.growth, {
      toValue: needed,
      ...POD_DND_SPRING,
      useNativeDriver: false
    }).start()
  }
  return {
    ...view,
    zone: next.zone,
    target: next.target,
    slot: plan.slot,
    drop: podTalkDrop(layout, view.item, next.target)
  }
}

/**
 * Whether a drop's commit may ease the list into its new layout: only where nothing on the stage
 * is slid or grown for the drag (a row joining a group, the first pin), since easing would start a
 * slid pin from where it stood before its slide.
 */
export function podTalkReflows(drop: PodTalkDrop, layout: PodTalkLayout | null): boolean {
  switch (drop.kind) {
    case 'assign':
      return !layout?.stage?.ids.includes(drop.botId)
    case 'place-pin':
      return !layout?.stage
    case 'unpin':
      return false
  }
}

/**
 * Where the first pin will stand once the stage appears at the top of the list: alone in the
 * middle. With the list scrolled so far that the stage would be off screen, the shelf's middle.
 */
function podFirstPinSlot(layout: PodTalkLayout, view: PodTalkDragView, scrollY: number): PodPoint {
  const { viewport, shelf } = layout
  const top = viewport.y - scrollY + POD_STAGE_PAD_TOP
  if (shelf && top + view.tile.height < viewport.y) {
    return {
      x: shelf.x + (shelf.width - view.tile.width) / 2,
      y: shelf.y + (shelf.height - view.tile.height) / 2
    }
  }
  return { x: viewport.x + (viewport.width - view.tile.width) / 2, y: top }
}

/**
 * Glides the floating copy to `to` (back to scale 1), or shrinks it away where it is, and waits for
 * the stage's slides to settle too: the order is committed only once everything stands still.
 */
export function podLandTalkDrag(
  view: PodTalkDragView,
  to: PodPoint | null,
  running: { count: number },
  settle: { growTo: number; collapse: boolean; expand: boolean }
): Promise<void> {
  const glide = { duration: POD_DND_LAND_MS, easing: Easing.out(Easing.cubic) }
  const settled = new Promise<void>((resolve) => {
    const started = Date.now()
    const check = () =>
      running.count === 0 || Date.now() - started > 320 ? resolve() : requestAnimationFrame(check)
    check()
  })
  const landed = new Promise<void>((resolve) =>
    Animated.parallel([
      ...(to
        ? [Animated.timing(view.position, { ...glide, toValue: to, useNativeDriver: false })]
        : []),
      Animated.timing(view.pop, {
        ...glide,
        toValue: to ? 1 : 0.86,
        useNativeDriver: POD_NATIVE_DRIVER
      }),
      Animated.timing(view.fade, {
        ...glide,
        toValue: to ? 1 : 0,
        useNativeDriver: POD_NATIVE_DRIVER
      }),
      // The stage settles at its new height as the copy lands, so the commit moves nothing.
      Animated.timing(view.growth, { ...glide, toValue: settle.growTo, useNativeDriver: false }),
      // A row being pinned folds out of the list, so the rows under it glide up instead of jumping.
      Animated.timing(view.collapse, {
        ...glide,
        toValue: settle.collapse ? 1 : 0,
        useNativeDriver: false
      }),
      Animated.timing(view.expand, {
        ...glide,
        toValue: settle.expand ? 1 : 0,
        useNativeDriver: false
      })
    ]).start(() => resolve())
  )
  return Promise.all([landed, settled]).then(() => undefined)
}

/** The tile an incoming row shows as over the stage: the size its new slot will have. */
export function podTalkTileSize(layout: PodTalkLayout): { width: number; height: number } {
  const stage = layout.stage
  if (!stage) {
    const width = Math.min(240, (layout.viewport.width - 20) * 0.62)
    return { width, height: 150 }
  }
  const height = podStageTypicalHeight(stage.heights, 150)
  const [first] = podStageLayout(stage.rect.width, [...stage.heights, height])
  return { width: first?.width ?? 120, height }
}
