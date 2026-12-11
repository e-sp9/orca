import type { PodFocusTarget } from './PodOverlay'

/** A right click opens what a long press opens. Only the web has one: nothing to add here. */
export function podContextMenu(_open: (origin: PodFocusTarget) => void, _keyboard = false): object {
  return {}
}
