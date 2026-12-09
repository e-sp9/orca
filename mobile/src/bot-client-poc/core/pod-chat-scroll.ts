// Where the chat's scroll sits against its newest row: close enough to keep following new rows, or
// far enough up that a button back to the newest is worth showing. A chat follows its newest row
// until the reader scrolls up; rows arriving, a card growing or the composer's dock changing height
// never end the following by themselves.

/** Within this distance of the end, new rows keep the chat pinned to the bottom. */
export const POD_STICK_TO_END = 120
/** Scrolled up further than this, the chat offers a way back to its newest row. */
export const POD_JUMP_LATEST_AFTER = 320

export type PodScrollMetrics = { offsetY: number; viewportHeight: number; contentHeight: number }

/** How far the bottom of the view is from the end of the content (0 at the newest row). */
export function podDistanceFromEnd(metrics: PodScrollMetrics): number {
  const distance = metrics.contentHeight - (metrics.offsetY + metrics.viewportHeight)
  return Number.isFinite(distance) ? Math.max(0, distance) : 0
}

export function podSticksToEnd(metrics: PodScrollMetrics): boolean {
  return podDistanceFromEnd(metrics) < POD_STICK_TO_END
}

export function podShowsJumpToLatest(metrics: PodScrollMetrics): boolean {
  return podDistanceFromEnd(metrics) > POD_JUMP_LATEST_AFTER
}

/** What one scroll event means for a chat that may be following its newest row. */
export type PodFollowStep = {
  /** The chat follows its newest row after this event. */
  following: boolean
  /** The content moved under a following chat: scroll to the end again. */
  refollow: boolean
}

/** Less than this is a layout's rounding, not a reader's scroll. */
export const POD_SCROLL_ROUNDING = 1.5
export const POD_READER_DRAG_MS = 4000

export type PodEndScroll = { fromY: number; targetY: number }

export function podReaderIsScrolling(readerUntil: number, now: number): boolean {
  return now < readerUntil
}

/**
 * A scroll near the end follows. Away from the end, the reader leaving ends the following: a drag
 * or its glide (`readerScrolling`, however slowly it moves), or a scroll up where there is no drag
 * to see (a mouse wheel). Anything else on a following chat is the content growing under it (rows
 * arriving, an image loading, a taller dock), so the chat scrolls to the end again and keeps
 * following.
 */
export function podFollowStep(
  following: boolean,
  previousOffsetY: number,
  metrics: PodScrollMetrics,
  readerScrolling: boolean,
  pending: PodEndScroll | null = null
): PodFollowStep {
  if (podSticksToEnd(metrics)) {
    return { following: true, refollow: false }
  }
  if (
    following &&
    !readerScrolling &&
    pending &&
    metrics.offsetY >= pending.fromY - POD_SCROLL_ROUNDING
  ) {
    return { following: true, refollow: false }
  }
  if (!following || readerScrolling || metrics.offsetY < previousOffsetY - POD_SCROLL_ROUNDING) {
    return { following: false, refollow: false }
  }
  return { following: true, refollow: true }
}
