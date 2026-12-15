import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import type { ScrollViewInstance } from 'react-native'
import {
  POD_READER_DRAG_MS,
  POD_SCROLL_ROUNDING,
  podDistanceFromEnd,
  podFollowStep,
  podReaderIsScrolling,
  podShowsJumpToLatest,
  type PodEndScroll,
  type PodScrollMetrics
} from '../core/pod-chat-scroll'

const GLIDE_MS = 1200
const WHEEL_MS = 400
const FOLLOW_AGAIN_MS = 160
const FOLLOW_EXPIRES_MS = 320
const REPLY_TOUCH_END_DISTANCE = 24

export function usePodChatFollow(options: {
  scroll: RefObject<Pick<ScrollViewInstance, 'scrollToEnd'> | null>
  offsetY: RefObject<number>
  revealing?: RefObject<boolean>
  onReaderScroll?: () => void
  onContentSizeChange?: () => void
  onMoved?: (metrics: PodScrollMetrics) => void
  onJumpVisibility: (visible: boolean) => void
}) {
  const { scroll, offsetY, revealing, onReaderScroll, onJumpVisibility } = options
  const { onMoved, onContentSizeChange } = options
  const following = useRef(true)
  const replyTouchHeld = useRef(false)
  const heldOffset = useRef<number | null>(null)
  const sizes = useRef({ contentHeight: 0, viewportHeight: 0 })
  const readerUntil = useRef(0)
  /** A finger is on the chat, from the drag's start until its end, its cancel or a long silence. */
  const dragging = useRef(false)
  const owed = useRef(false)
  const pending = useRef<PodEndScroll | null>(null)
  const frame = useRef<number | null>(null)
  const later = useRef<ReturnType<typeof setTimeout> | null>(null)
  const again = useRef<ReturnType<typeof setTimeout> | null>(null)
  const expires = useRef<ReturnType<typeof setTimeout> | null>(null)

  const metricsNow = useCallback(() => ({ ...sizes.current, offsetY: offsetY.current }), [offsetY])
  const updateJump = useCallback(() => {
    const metrics = metricsNow()
    onMoved?.(pending.current ? { ...metrics, offsetY: pending.current.targetY } : metrics)
    const showJump =
      replyTouchHeld.current && !following.current
        ? podDistanceFromEnd(metrics) > REPLY_TOUCH_END_DISTANCE
        : podShowsJumpToLatest(metrics)
    onJumpVisibility(metrics.viewportHeight > 0 && !pending.current && showJump)
  }, [metricsNow, onJumpVisibility, onMoved])
  const cancelEnd = useCallback(() => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    if (again.current !== null) {
      clearTimeout(again.current)
      again.current = null
    }
    if (expires.current !== null) {
      clearTimeout(expires.current)
      expires.current = null
    }
    pending.current = null
  }, [])

  const followEnd = useCallback(
    (layoutChanged = false) => {
      if (!following.current || podReaderIsScrolling(readerUntil.current, Date.now())) {
        owed.current = following.current
        updateJump()
        return
      }
      owed.current = false
      const metrics = metricsNow()
      const distance = podDistanceFromEnd(metrics)
      cancelEnd()
      // The new padding can be committed before the scroll view reports its resized content.
      if (!layoutChanged && distance <= POD_SCROLL_ROUNDING) {
        updateJump()
        return
      }
      pending.current = { fromY: metrics.offsetY, targetY: metrics.offsetY + distance }
      const jump = () => scroll.current?.scrollToEnd({ animated: false })
      // During a reveal the next layout is itself a retry. Only the final layout needs timers.
      if (revealing?.current) {
        jump()
        updateJump()
        return
      }
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        jump()
      })
      again.current = setTimeout(() => {
        again.current = null
        jump()
      }, FOLLOW_AGAIN_MS)
      expires.current = setTimeout(() => {
        expires.current = null
        pending.current = null
        updateJump()
      }, FOLLOW_EXPIRES_MS)
      jump()
      updateJump()
    },
    [cancelEnd, metricsNow, revealing, scroll, updateJump]
  )

  const latest = useRef(followEnd)
  useEffect(() => {
    latest.current = followEnd
  }, [followEnd])
  useEffect(
    () => () => {
      if (later.current !== null) {
        clearTimeout(later.current)
      }
      cancelEnd()
    },
    [cancelEnd]
  )

  const hold = useCallback((ms: number) => {
    readerUntil.current = Date.now() + ms
    if (later.current !== null) {
      clearTimeout(later.current)
    }
    later.current = setTimeout(() => {
      later.current = null
      // The hold ran out with no word of the drag's end: the drag is over.
      dragging.current = false
      if (owed.current) {
        latest.current()
      }
    }, ms)
  }, [])
  const beginReaderScroll = useCallback(
    (ms: number) => {
      owed.current ||= pending.current !== null
      cancelEnd()
      hold(ms)
      onReaderScroll?.()
      updateJump()
    },
    [cancelEnd, hold, onReaderScroll, updateJump]
  )

  const clampToEnd = useCallback(
    (contentHeight: number, viewportHeight: number) => {
      const maxY = Math.max(0, contentHeight - viewportHeight)
      offsetY.current = Math.min(offsetY.current, maxY)
      // Native can report the clamped scroll before or after the new content size.
      if (pending.current) {
        pending.current.fromY = Math.min(pending.current.fromY, maxY)
        pending.current.targetY = Math.min(pending.current.targetY, maxY)
      }
    },
    [offsetY]
  )

  const onScroll = useCallback(
    (metrics: PodScrollMetrics) => {
      clampToEnd(metrics.contentHeight, metrics.viewportHeight)
      const previousY = offsetY.current
      const end = pending.current
      const movedUp = metrics.offsetY < (end?.fromY ?? previousY) - POD_SCROLL_ROUNDING
      // A drag holds the chat for as long as its scroll events keep coming, however slowly it
      // moves: each one pushes the hold's end out again. Only a drag that falls silent for
      // POD_READER_DRAG_MS (its end or cancel never arrived, or the finger rests) lets go.
      if (dragging.current) {
        hold(POD_READER_DRAG_MS)
      }
      const now = Date.now()
      const resized =
        Math.abs(metrics.contentHeight - sizes.current.contentHeight) > POD_SCROLL_ROUNDING ||
        metrics.viewportHeight !== sizes.current.viewportHeight
      offsetY.current = Math.min(
        metrics.offsetY,
        Math.max(0, metrics.contentHeight - metrics.viewportHeight)
      )
      sizes.current = {
        contentHeight: metrics.contentHeight,
        viewportHeight: metrics.viewportHeight
      }
      // A layout pass can shift the scroll anchor upwards even as the content grows.
      if (movedUp && !resized && !podReaderIsScrolling(readerUntil.current, now)) {
        beginReaderScroll(WHEEL_MS)
      }
      const wasReplyTouchHeld = replyTouchHeld.current
      // A layout-only scroll event can still report the old end after content expands.
      if (
        (heldOffset.current !== null &&
          !dragging.current &&
          Math.abs(metrics.offsetY - heldOffset.current) <= POD_SCROLL_ROUNDING) ||
        (wasReplyTouchHeld && podDistanceFromEnd(metrics) > REPLY_TOUCH_END_DISTANCE)
      ) {
        updateJump()
        return
      }
      heldOffset.current = null
      const step = podFollowStep(
        following.current,
        resized ? Math.min(previousY, metrics.offsetY) : previousY,
        metrics,
        podReaderIsScrolling(readerUntil.current, now),
        pending.current
      )
      following.current = step.following
      if (step.following) {
        replyTouchHeld.current = false
      }
      owed.current &&= step.following
      if (pending.current && metrics.offsetY >= pending.current.targetY - POD_SCROLL_ROUNDING) {
        cancelEnd()
      }
      if (step.refollow || (resized && step.following && !wasReplyTouchHeld)) {
        followEnd()
      }
      updateJump()
    },
    [clampToEnd, offsetY, beginReaderScroll, cancelEnd, followEnd, hold, updateJump]
  )

  const scrollProps = useMemo(
    () => ({
      onScrollBeginDrag: () => {
        heldOffset.current = null
        dragging.current = true
        beginReaderScroll(POD_READER_DRAG_MS)
      },
      onScrollEndDrag: () => {
        dragging.current = false
        hold(GLIDE_MS)
      },
      onMomentumScrollBegin: () => {
        if (podReaderIsScrolling(readerUntil.current, Date.now())) {
          hold(POD_READER_DRAG_MS)
        }
      },
      onMomentumScrollEnd: () => {
        dragging.current = false
        hold(0)
      },
      onTouchCancel: () => {
        dragging.current = false
        hold(0)
      },
      onLayout: (event: { nativeEvent: { layout: { height: number } } }) => {
        const height = event.nativeEvent.layout.height
        const shouldFollow =
          sizes.current.viewportHeight === 0 || height < sizes.current.viewportHeight
        sizes.current.viewportHeight = height
        clampToEnd(sizes.current.contentHeight, height)
        if (shouldFollow) {
          followEnd()
        }
        updateJump()
      },
      onContentSizeChange: (_width: number, height: number) => {
        const size = sizes.current
        size.contentHeight = height
        clampToEnd(height, size.viewportHeight)
        if (
          replyTouchHeld.current &&
          size.viewportHeight > 0 &&
          podDistanceFromEnd(metricsNow()) <= REPLY_TOUCH_END_DISTANCE
        ) {
          following.current = true
          replyTouchHeld.current = false
          heldOffset.current = null
        } else {
          // Android can report the new height in onScroll before committing the last line.
          followEnd(true)
        }
        updateJump()
        onContentSizeChange?.()
      }
    }),
    [clampToEnd, beginReaderScroll, followEnd, hold, metricsNow, onContentSizeChange, updateJump]
  )

  const leave = useCallback(
    (replyTouched = false) => {
      following.current = false
      replyTouchHeld.current = replyTouched
      owed.current = false
      cancelEnd()
      updateJump()
    },
    [cancelEnd, updateJump]
  )

  const holdAtOffset = useCallback(
    (replyTouched = false) => {
      leave(replyTouched)
      heldOffset.current = offsetY.current
    },
    [leave, offsetY]
  )

  const onReplyTouch = useCallback(() => {
    if (revealing?.current) {
      holdAtOffset(true)
      onReaderScroll?.()
    }
  }, [holdAtOffset, onReaderScroll, revealing])

  const jumpToLatest = useCallback(() => {
    heldOffset.current = null
    leave()
    hold(0)
    const metrics = metricsNow()
    scroll.current?.scrollToEnd({ animated: podDistanceFromEnd(metrics) < metrics.viewportHeight })
  }, [hold, leave, metricsNow, scroll])

  return { followEnd, onScroll, scrollProps, leave, holdAtOffset, jumpToLatest, onReplyTouch }
}
