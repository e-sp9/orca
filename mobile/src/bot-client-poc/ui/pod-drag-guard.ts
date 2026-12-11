// What a draggable item needs on top of the responder system, per platform. A phone has nothing to
// add: a touch the item took never reaches its Pressable.
export type PodDragGuard = {
  /** The pointer press the item handled has just ended. */
  mark: () => void
  /** On the item's outer view. */
  ref: (node: unknown) => void
  /** Extra style for the item's outer view. */
  style: object | null
}

export function podDragGuard(): PodDragGuard {
  return { mark: () => {}, ref: () => {}, style: null }
}

/**
 * Keeps a scroll view where it is when the rows inside it change place. A phone's scroll views
 * already do; nothing to add here.
 */
export function podHoldScrollAnchor(_node: unknown): void {}
