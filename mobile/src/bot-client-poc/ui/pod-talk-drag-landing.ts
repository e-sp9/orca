import { Animated, Easing } from 'react-native'
import { POD_DND_LAND_MS, type PodPoint } from '../core/pod-dnd'
import { POD_STAGE_PAD_TOP } from '../core/pod-dnd-stage'
import {
  podTalkStageGrowth,
  podTalkStageRect,
  type PodTalkDrop,
  type PodTalkLayout
} from '../core/pod-talk-dnd'
import { POD_NATIVE_DRIVER, podSettleDrag, podSlideAll } from './pod-dnd-measure'
import type { PodTalkDragView, PodTalkSession } from './pod-talk-drag'

/** Where the floating copy lands for `drop`, in the pane; null fades it out where it is. */
function podTalkLanding(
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
  current: PodTalkSession,
  drop: PodTalkDrop | null,
  scrollY: number,
  signal: AbortSignal
): Promise<boolean> {
  const { view, layout, running } = current
  const home = drop === null || (view.item.kind === 'pin' && drop.kind === 'assign')
  if (home) {
    podSlideAll(view.slides, new Map(), running)
  }
  const to = podTalkLanding(current, home ? null : drop, scrollY)
  const growTo =
    home || !layout ? 0 : podTalkStageGrowth(layout, view.item, current.position.target)
  const collapse = drop?.kind === 'place-pin' && view.item.kind === 'row'
  const expand = drop?.kind === 'unpin'
  const glide = { duration: POD_DND_LAND_MS, easing: Easing.out(Easing.cubic) }
  return podSettleDrag(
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
      Animated.timing(view.growth, { ...glide, toValue: growTo, useNativeDriver: false }),
      // A row being pinned folds out of the list, so the rows under it glide up instead of jumping.
      Animated.timing(view.collapse, {
        ...glide,
        toValue: collapse ? 1 : 0,
        useNativeDriver: false
      }),
      Animated.timing(view.expand, {
        ...glide,
        toValue: expand ? 1 : 0,
        useNativeDriver: false
      })
    ]),
    running,
    signal
  )
}
