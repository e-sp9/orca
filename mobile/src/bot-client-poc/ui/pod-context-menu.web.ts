import { podWebElement, type PodFocusTarget } from './PodOverlay'

type ContextMenuEvent = { preventDefault: () => void; currentTarget: unknown }

/** A right click opens what a long press opens, in place of the browser's own menu. */
export function podContextMenu(open: (origin: PodFocusTarget) => void): object {
  return {
    onContextMenu: (event: ContextMenuEvent) => {
      event.preventDefault()
      open(podWebElement(event.currentTarget))
    }
  }
}
