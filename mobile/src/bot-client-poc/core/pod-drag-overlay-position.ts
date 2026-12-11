import { POD_DND_LIFT_SCALE } from './pod-dnd'

export const POD_DRAG_OVERLAY_INSET = 8

export function podDragOverlayX(paneWidth: number, width: number, centre: number) {
  const left = POD_DRAG_OVERLAY_INSET
  const right = Math.max(left, paneWidth - width - left)
  const shift = centre - width / 2
  return {
    inputRange: [left - shift, Math.max(left + 1, right) - shift],
    outputRange: [left, right],
    extrapolate: 'clamp' as const
  }
}

export function podDragNoteOffset(top: number, height: number, noteHeight: number): number {
  const visualTop = top - (height * (POD_DND_LIFT_SCALE - 1)) / 2
  return visualTop - noteHeight - POD_DRAG_OVERLAY_INSET
}
