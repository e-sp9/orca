// What a draggable item needs on top of the responder system in a browser. The browser still sends
// a click to the item's Pressable after the mouse press the item handled itself (a tap it already
// acted on, a drag, a held press that opened the menu): it is stopped before the Pressable sees it,
// while a click with no press before it (a screen reader's) goes through. The item's text can't be
// selected, so a drag never turns into a text selection, and its images never start the browser's
// own drag.
import type { PodDragGuard } from './pod-drag-guard'

/** A click this soon after the press ended belongs to that press. */
const CLICK_AFTER_PRESS_MS = 700

export function podDragGuard(): PodDragGuard {
  let endedAt = Number.NEGATIVE_INFINITY
  let attached: HTMLElement | null = null
  const onClick = (event: Event) => {
    if (performance.now() - endedAt < CLICK_AFTER_PRESS_MS) {
      event.stopPropagation()
      event.preventDefault()
    }
  }
  const onDragStart = (event: Event) => event.preventDefault()
  return {
    mark: () => {
      endedAt = performance.now()
    },
    ref: (node: unknown) => {
      const element =
        typeof HTMLElement !== 'undefined' && node instanceof HTMLElement ? node : null
      if (element === attached) {
        return
      }
      attached?.removeEventListener('click', onClick, true)
      attached?.removeEventListener('dragstart', onDragStart, true)
      attached = element
      element?.addEventListener('click', onClick, true)
      element?.addEventListener('dragstart', onDragStart, true)
    },
    style: { userSelect: 'none', WebkitUserSelect: 'none' }
  }
}

/**
 * Keeps a scroll view where it is when the rows inside it change place (a drop moves a row into
 * another section, a group to another place), as a phone's scroll view does. Without this the
 * browser scrolls to keep whatever row it picked as an anchor in view, and the list jumps.
 */
export function podHoldScrollAnchor(node: unknown): void {
  if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
    node.style.setProperty('overflow-anchor', 'none')
  }
}
