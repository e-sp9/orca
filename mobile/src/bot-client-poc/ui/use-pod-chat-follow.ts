// Keeps a chat at its newest row as rows arrive, cards grow or the composer's dock changes height,
// and lets go the moment the reader scrolls. While the reader's finger owns the scroll (a drag and
// its glide, or a wheel turning up) nothing here moves the chat. Callers ask for the end only when
// something grew (rows, a card, the dock); a growth that came during the reader's hold is answered
// once the finger lets go, if the chat still follows, so where the reader merely chose to stop is
// left alone. core/pod-chat-scroll decides what each scroll event means.
import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import type { ScrollViewInstance } from 'react-native'
import { podFollowStep, type PodScrollMetrics } from '../core/pod-chat-scroll'

/** After a drag ends, how long a scroll still counts as the reader's (its glide may not report). */
const GLIDE_MS = 1200
/** The longest a reported glide counts as the reader's, should its end never be reported. */
const GLIDE_MAX_MS = 4000
/** A scroll up with no drag to see (a mouse wheel) counts as the reader's for this long. */
const WHEEL_MS = 400
/** Less than this is a layout's rounding, not a wheel. */
const WHEEL_MOVED = 1.5
/** A beat past the end of the reader's hold, so the move after it finds it over. */
const SETTLE_SLACK_MS = 16
/** The last try at reaching the end, for a layout that took longer than a frame. */
const FOLLOW_AGAIN_MS = 160
/** The content counts as grown from this much more height. */
const GREW = 1

export function usePodChatFollow(options: {
  scroll: RefObject<ScrollViewInstance | null>
  /** The chat's scroll offset, kept here for the caller to read. */
  offsetY: RefObject<number>
  /** The chat was moved to its end: anything measured against the offset is due again. */
  onMoved: () => void
}) {
  const { scroll, offsetY, onMoved } = options
  const following = useRef(true)
  const contentHeight = useRef(0)
  const viewportHeight = useRef(0)
  const readerUntil = useRef(0)
  /** Something grew under a following chat while the reader's finger owned the scroll. */
  const owed = useRef(false)
  const later = useRef<ReturnType<typeof setTimeout> | null>(null)
  const again = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Now, on the next frame and once more a moment later: the native list may not have laid the new
  // rows (or the taller dock's padding) out yet. A jump made while the list is still laying out
  // may bring no scroll event (seen on Android), so where it lands is worked out here.
  const followEnd = useCallback(() => {
    const free = () => following.current && Date.now() >= readerUntil.current
    if (!free()) {
      owed.current = following.current
      return
    }
    owed.current = false
    const jump = () => {
      if (free()) {
        scroll.current?.scrollToEnd({ animated: false })
      }
    }
    jump()
    requestAnimationFrame(jump)
    if (again.current) {
      clearTimeout(again.current)
    }
    again.current = setTimeout(jump, FOLLOW_AGAIN_MS)
    offsetY.current = Math.max(0, contentHeight.current - viewportHeight.current)
    onMoved()
  }, [scroll, offsetY, onMoved])

  const latest = useRef(followEnd)
  useEffect(() => {
    latest.current = followEnd
  }, [followEnd])
  useEffect(
    () => () => {
      if (later.current) {
        clearTimeout(later.current)
      }
      if (again.current) {
        clearTimeout(again.current)
      }
    },
    []
  )
  /** The reader's hold ends in `ms`: answer a growth that came during it. */
  const settleIn = useCallback((ms: number) => {
    if (later.current) {
      clearTimeout(later.current)
    }
    later.current = setTimeout(() => {
      later.current = null
      if (owed.current) {
        latest.current()
      }
    }, ms)
  }, [])

  /** Takes one scroll event; answers whether the chat still follows its newest row. */
  const onScroll = useCallback(
    (metrics: PodScrollMetrics): boolean => {
      const now = Date.now()
      if (metrics.offsetY < offsetY.current - WHEEL_MOVED && now + WHEEL_MS > readerUntil.current) {
        readerUntil.current = now + WHEEL_MS
        settleIn(WHEEL_MS + SETTLE_SLACK_MS)
      }
      const step = podFollowStep(
        following.current,
        offsetY.current,
        metrics,
        now < readerUntil.current
      )
      following.current = step.following
      owed.current = owed.current && step.following
      offsetY.current = metrics.offsetY
      contentHeight.current = metrics.contentHeight
      viewportHeight.current = metrics.viewportHeight
      if (step.refollow) {
        followEnd()
      }
      return step.following
    },
    [offsetY, followEnd, settleIn]
  )

  /** What the chat's ScrollView needs to report its drags and sizes. */
  const scrollProps = useMemo(
    () => ({
      onScrollBeginDrag: () => {
        readerUntil.current = Number.POSITIVE_INFINITY
      },
      onScrollEndDrag: () => {
        readerUntil.current = Date.now() + GLIDE_MS
        settleIn(GLIDE_MS + SETTLE_SLACK_MS)
      },
      onMomentumScrollBegin: () => {
        readerUntil.current = Date.now() + GLIDE_MAX_MS
        settleIn(GLIDE_MAX_MS + SETTLE_SLACK_MS)
      },
      onMomentumScrollEnd: () => {
        readerUntil.current = 0
        settleIn(0)
      },
      onLayout: (event: { nativeEvent: { layout: { height: number } } }) => {
        viewportHeight.current = event.nativeEvent.layout.height
      },
      onContentSizeChange: (_width: number, height: number) => {
        const grew = height > contentHeight.current + GREW
        contentHeight.current = height
        if (grew) {
          followEnd()
        }
      }
    }),
    [followEnd, settleIn]
  )

  /** The chat was sent somewhere else on purpose (back to a waiting card). */
  const leave = useCallback(() => {
    following.current = false
  }, [])

  return { followEnd, onScroll, scrollProps, leave }
}
