// The talk list drag's pieces that need no React: what a drag carries, reading the list's layout
// when a drag lifts, the floating copy as it starts, where it lands and the landing itself.
import { Animated } from 'react-native'
import {
  POD_DND_LIFT_SCALE,
  POD_DND_SPRING,
  podAutoScrollVelocity,
  type PodPoint,
  type PodRect
} from '../core/pod-dnd'
import type { PodPointerKind } from '../core/pod-dnd-sensor'
import { podStageLayout, podStageTypicalHeight } from '../core/pod-dnd-stage'
import {
  podTalkDrop,
  podTalkPosition,
  podTalkStageGrowth,
  podTalkStagePlan,
  type PodTalkDragItem,
  type PodTalkDrop,
  type PodTalkLayout,
  type PodTalkPosition,
  type PodTalkTarget,
  type PodTalkZoneId
} from '../core/pod-talk-dnd'
import { POD_NATIVE_DRIVER, podSlideAll } from './pod-dnd-measure'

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

export function podRaiseTalkDrag(view: PodTalkDragView): void {
  Animated.spring(view.pop, {
    toValue: POD_DND_LIFT_SCALE,
    stiffness: 420,
    damping: 30,
    mass: 0.8,
    useNativeDriver: POD_NATIVE_DRIVER
  }).start()
}

export function podStopTalkDrag(view: PodTalkDragView): void {
  for (const value of [
    view.position,
    view.pop,
    view.fade,
    view.growth,
    view.morph,
    view.chip,
    view.collapse,
    view.expand,
    ...view.slides.values()
  ]) {
    value.stopAnimation()
  }
}

export function podPlaceTalkDrag(current: PodTalkSession, point: PodPoint): void {
  current.pointer = point
  const { grab } = current.view
  current.view.position.setValue({
    x: point.x - grab.x - current.pane.x,
    y: point.y - grab.y - current.pane.y
  })
}

export function podEvaluateTalkDrag(
  current: PodTalkSession,
  scrollY: number,
  pillsX: number,
  pinTotal: number
): PodTalkDragView | null {
  const { layout, view, pointer } = current
  if (!layout) {
    return null
  }
  const centre = {
    x: pointer.x - view.grab.x + view.size.width / 2,
    y: pointer.y - view.grab.y + view.size.height / 2
  }
  const next = podTalkPosition({
    layout,
    scrollY,
    item: view.item,
    pointer,
    centre,
    current: current.position,
    pinTotal,
    pillsX,
    growth: current.grown
  })
  const moved =
    next.zone !== current.position.zone ||
    JSON.stringify(next.target) !== JSON.stringify(current.position.target)
  current.position = next
  if (!moved) {
    return null
  }
  current.view = podTalkReplan(current, next)
  return current.view
}

/**
 * What the edge scroll moves and how fast: the group pills' row sideways while the drag is over
 * the pills, the list up and down while it is over the stage or the list, nothing elsewhere.
 */
export function podTalkEdge(
  current: PodTalkSession,
  dockHeight: number,
  listHeight: number,
  stripWidth: number
): { kind: 'list' | 'strip'; velocity: number } {
  const { layout, position, pointer } = current
  if (layout && position.zone === 'pills' && layout.pillsRect) {
    const { x, width } = layout.pillsRect
    return {
      kind: 'strip',
      velocity: podAutoScrollVelocity(pointer.x, x, x + (stripWidth || width))
    }
  }
  if (!layout || (position.zone !== 'list' && position.zone !== 'stage')) {
    return { kind: 'list', velocity: 0 }
  }
  const top = layout.shelf ? layout.shelf.y + layout.shelf.height : layout.viewport.y
  const bottom = layout.viewport.y + (listHeight || layout.viewport.height) - dockHeight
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
