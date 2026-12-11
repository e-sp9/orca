import { podWebElement, type PodFocusTarget } from './PodOverlay'

type ContextMenuEvent = { preventDefault: () => void; currentTarget: unknown }

type MenuKeyEvent = ContextMenuEvent & { key: string; shiftKey: boolean; repeat: boolean }

/** A right click opens what a long press opens, in place of the browser's own menu. */
export function podContextMenu(open: (origin: PodFocusTarget) => void, keyboard = false) {
  const show = (event: ContextMenuEvent) => {
    event.preventDefault()
    open(podWebElement(event.currentTarget))
  }
  return {
    onContextMenu: show,
    ...(keyboard && {
      'aria-keyshortcuts': 'ContextMenu Shift+F10',
      onKeyDown: (event: MenuKeyEvent) => {
        if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
          event.preventDefault()
          if (!event.repeat) {
            open(podWebElement(event.currentTarget))
          }
        }
      }
    })
  }
}
