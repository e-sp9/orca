// A drag across the talk list, kept pure: where it is (the group pills, the pinned stage, the list
// under it), what letting go there would do, and where each pin on the stage stands meanwhile.
//   A pin    — moves along the stage; dropped on the list it is unpinned (and moved into the
//              group of the section it lands on); dropped on a group pill it joins that group.
//   A row    — dropped on the stage it is pinned right where it lands (the pins make room, and
//              refuse once the stage is full); on another section or a group pill it joins that
//              group ("その他" takes it out of every group).
// Everything is read from the layout measured when the drag began, moved by how far the list has
// scrolled since.
import { POD_PINNED_MAX } from './pod-bot-list'
import { POD_GROUP_OTHER } from './pod-bot-groups'
import {
  podInserted,
  podMoved,
  podOffsetRect,
  podOverIndex,
  podSlides,
  podZoneAt,
  type PodPoint,
  type PodRect
} from './pod-dnd'
import {
  POD_STAGE_PAD_BOTTOM,
  podStageHeightsFor,
  podStageLayout,
  podStageTypicalHeight
} from './pod-dnd-stage'

/** Where a section heading or a pill counts as left behind (dp past its edge). */
export const POD_TALK_TARGET_MARGIN = 16
/** The incoming row's place in a stage order. */
export const POD_STAGE_INCOMING = '~incoming'

export type PodTalkDragItem = {
  kind: 'pin' | 'row'
  botId: string
  /** The group the bot is in, or null. */
  groupId: string | null
  /** The list section a row was picked up from. */
  sectionId: string | null
}

export type PodTalkZoneId = 'pills' | 'stage' | 'list'

export type PodTalkTarget =
  | { zone: 'stage'; index: number }
  | { zone: 'stage-full' }
  /** `sectionId` is the section under the drag, or null for a plain list. */
  | { zone: 'list'; sectionId: string | null }
  | { zone: 'pill'; groupId: string }

export type PodTalkLayout = {
  /** The list's scroll offset when this was measured, and the group pills' row's. */
  scrollY: number
  pillsX: number
  /** The scrolled list on screen (what scrolls under the stage and the sections). */
  viewport: PodRect
  /** The group pills' row, and one rect per group pill (not "すべて" or "編集"). */
  pillsRect: PodRect | null
  pills: readonly { id: string; rect: PodRect }[]
  /** The stage as measured: its rect, and its pins in order with each tile's own height. */
  stage: { rect: PodRect; ids: readonly string[]; heights: readonly number[] } | null
  /** Where a row can be dropped to pin it when no pin is on screen. */
  shelf: PodRect | null
  sections: readonly { id: string; rect: PodRect; named: boolean }[]
  wide: boolean
  /** The incoming row's own height as a tile, once its floating tile has been laid out. */
  incomingHeight?: number
  /** A row's height in the list. */
  rowHeight?: number
}

export type PodTalkPosition = { zone: PodTalkZoneId | null; target: PodTalkTarget | null }

function shifted(layout: PodTalkLayout, rect: PodRect, scrollY: number): PodRect {
  return podOffsetRect(rect, 0, layout.scrollY - scrollY)
}

/** The stage as it stands on screen now, in window coordinates. */
export function podTalkStageRect(layout: PodTalkLayout, scrollY: number): PodRect | null {
  return layout.stage ? shifted(layout, layout.stage.rect, scrollY) : null
}

/**
 * The zones on screen now. `growth` is how much taller the stage stands while a drag needs another
 * row on it (the list under it has moved down by as much).
 */
export function podTalkZones(layout: PodTalkLayout, scrollY: number, growth = 0) {
  const { viewport } = layout
  const zones: { id: PodTalkZoneId; rect: PodRect }[] = []
  if (layout.pillsRect) {
    zones.push({ id: 'pills', rect: layout.pillsRect })
  }
  const measured = podTalkStageRect(layout, scrollY)
  const stage = measured ? { ...measured, height: measured.height + growth } : layout.shelf
  let listTop = viewport.y
  if (stage) {
    const top = Math.max(stage.y, viewport.y)
    const bottom = Math.min(stage.y + stage.height, viewport.y + viewport.height)
    if (bottom > top) {
      zones.push({ id: 'stage', rect: { ...stage, y: top, height: bottom - top } })
    }
    listTop = Math.max(listTop, bottom)
  }
  const bottom = viewport.y + viewport.height
  if (bottom > listTop) {
    zones.push({ id: 'list', rect: { ...viewport, y: listTop, height: bottom - listTop } })
  }
  return zones
}

/** Where each tile stands on the stage, relative to it, for the pins in `ids` order. */
function stageSlots(layout: PodTalkLayout, ids: readonly string[]): PodRect[] {
  const stage = layout.stage
  if (!stage) {
    return []
  }
  const own = new Map(stage.ids.map((id, index) => [id, stage.heights[index] ?? 0]))
  const typical = podStageTypicalHeight(stage.heights, 120)
  const heights = podStageHeightsFor(
    ids.map((id) => own.get(id) ?? typical),
    stage.ids.length,
    ids.length,
    layout.wide
  )
  const incomingHeight = layout.incomingHeight
  if (incomingHeight !== undefined) {
    ids.forEach((id, index) => {
      if (!own.has(id)) {
        heights[index] = incomingHeight
      }
    })
  }
  return podStageLayout(stage.rect.width, heights)
}

/** The stage's order while the drag is at `target`: the pins and the incoming row's place. */
export function podTalkStageOrder(
  layout: PodTalkLayout,
  item: PodTalkDragItem,
  target: PodTalkTarget | null
): string[] {
  const ids = layout.stage?.ids ?? []
  const from = item.kind === 'pin' ? ids.indexOf(item.botId) : -1
  if (from !== -1) {
    return target?.zone === 'stage'
      ? podMoved(ids, from, target.index)
      : ids.filter((id) => id !== item.botId)
  }
  return item.kind === 'row' && target?.zone === 'stage' && ids.length > 0
    ? podInserted(ids, POD_STAGE_INCOMING, target.index)
    : [...ids]
}

/**
 * The stage while the drag is at `target`: how far each pin slides from its own tile, and the
 * slot (relative to the stage) of the dragged pin or the incoming row.
 */
export function podTalkStagePlan(
  layout: PodTalkLayout,
  item: PodTalkDragItem,
  target: PodTalkTarget | null
): { slides: Map<string, PodPoint>; slot: PodRect | null } {
  const ids = layout.stage?.ids ?? []
  const own = new Map(stageSlots(layout, ids).map((rect, index) => [ids[index] ?? '', rect]))
  const order = podTalkStageOrder(layout, item, target)
  const targets = stageSlots(layout, order)
  const at = order.indexOf(item.kind === 'pin' ? item.botId : POD_STAGE_INCOMING)
  return { slides: podSlides(own, order, targets), slot: targets[at] ?? null }
}

/**
 * How much taller (or, negative, shorter) the stage stands with the drag at `target` than as it
 * was measured: a pin from the list may need another row, a pin taken off may empty one. A stage
 * left with no pin goes away entirely.
 */
export function podTalkStageGrowth(
  layout: PodTalkLayout,
  item: PodTalkDragItem,
  target: PodTalkTarget | null
): number {
  const stage = layout.stage
  if (!stage) {
    return 0
  }
  const slots = stageSlots(layout, podTalkStageOrder(layout, item, target))
  const bottom = Math.max(0, ...slots.map((slot) => slot.y + slot.height))
  const height = slots.length === 0 ? 0 : bottom + POD_STAGE_PAD_BOTTOM
  return height - stage.rect.height
}

/** The slots a drag on the stage is judged against, in window coordinates. */
function stageTargets(layout: PodTalkLayout, item: PodTalkDragItem, scrollY: number): PodRect[] {
  const stage = podTalkStageRect(layout, scrollY)
  const ids = layout.stage?.ids ?? []
  if (!stage) {
    return []
  }
  const order = item.kind === 'pin' && ids.includes(item.botId) ? ids : [...ids, POD_STAGE_INCOMING]
  return stageSlots(layout, order).map((rect) => podOffsetRect(rect, stage.x, stage.y))
}

/** The group a drop on this section puts a bot in: null for "その他". */
export function podSectionGroup(sectionId: string): string | null {
  return sectionId === POD_GROUP_OTHER ? null : sectionId
}

/**
 * Where a drag is now. `pointer` is the finger; `centre` is the dragged pin's centre, which picks
 * its slot on the stage (an incoming row is shown as a tile under the finger, so it goes by the
 * finger). `pinTotal` counts every pin, those of other groups included.
 */
export function podTalkPosition(input: {
  layout: PodTalkLayout
  scrollY: number
  item: PodTalkDragItem
  pointer: PodPoint
  centre: PodPoint
  current: PodTalkPosition
  pinTotal: number
  /** How far the group pills' row is scrolled now (it scrolls under a drag near its ends). */
  pillsX?: number
  /** How much taller the stage stands for this drag (podTalkStageGrowth). */
  growth?: number
}): PodTalkPosition {
  const { layout, scrollY, item, pointer, current } = input
  const growth = input.growth ?? 0
  const zone = podZoneAt(podTalkZones(layout, scrollY, growth), current.zone, pointer)
  const was = current.target
  switch (zone) {
    case 'pills': {
      const held = was?.zone === 'pill' ? was.groupId : null
      const moved = layout.pillsX - (input.pillsX ?? layout.pillsX)
      const pills = layout.pills.map((pill) => ({
        id: pill.id,
        rect: podOffsetRect(pill.rect, moved, 0)
      }))
      const pill = podZoneAt(pills, held, pointer, POD_TALK_TARGET_MARGIN)
      return { zone, target: pill === null ? null : { zone: 'pill', groupId: pill } }
    }
    case 'stage': {
      if (item.kind === 'row' && input.pinTotal >= POD_PINNED_MAX) {
        return { zone, target: { zone: 'stage-full' } }
      }
      if (item.kind === 'row' && !layout.stage) {
        return { zone, target: { zone: 'stage', index: 0 } }
      }
      const slots = stageTargets(layout, item, scrollY)
      const held = was?.zone === 'stage' ? was.index : null
      const index = podOverIndex(slots, held, item.kind === 'pin' ? input.centre : pointer)
      return { zone, target: index === null ? null : { zone: 'stage', index } }
    }
    case 'list': {
      const sections = layout.sections
        .filter((section) => section.named)
        .map((section) => ({
          id: section.id,
          rect: podOffsetRect(shifted(layout, section.rect, scrollY), 0, growth)
        }))
      const held = was?.zone === 'list' ? was.sectionId : null
      const sectionId = podZoneAt(sections, held, pointer, POD_TALK_TARGET_MARGIN)
      return { zone, target: { zone: 'list', sectionId } }
    }
    case null:
      return { zone: null, target: null }
  }
}

export type PodTalkDrop =
  | { kind: 'place-pin'; botId: string; index: number }
  | { kind: 'unpin'; botId: string; groupId: string | null | undefined }
  | { kind: 'assign'; botId: string; groupId: string | null }

/**
 * What letting go at `target` does; null when it changes nothing (back where it was, its own
 * section or group, a full stage). For an unpin, `groupId` undefined keeps the bot's group.
 */
export function podTalkDrop(
  layout: PodTalkLayout,
  item: PodTalkDragItem,
  target: PodTalkTarget | null
): PodTalkDrop | null {
  if (!target || target.zone === 'stage-full') {
    return null
  }
  const ids = layout.stage?.ids ?? []
  switch (target.zone) {
    case 'stage':
      if (item.kind === 'pin' && ids.indexOf(item.botId) === target.index) {
        return null
      }
      return { kind: 'place-pin', botId: item.botId, index: target.index }
    case 'pill':
      return target.groupId === item.groupId
        ? null
        : { kind: 'assign', botId: item.botId, groupId: target.groupId }
    case 'list': {
      const group = target.sectionId === null ? undefined : podSectionGroup(target.sectionId)
      if (item.kind === 'pin') {
        return {
          kind: 'unpin',
          botId: item.botId,
          groupId: group === item.groupId ? undefined : group
        }
      }
      if (group === undefined || target.sectionId === item.sectionId || group === item.groupId) {
        return null
      }
      return { kind: 'assign', botId: item.botId, groupId: group }
    }
  }
}
