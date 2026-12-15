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

export function usePodChatFollow(options: {
  scroll: RefObject<Pick<ScrollViewInstance, 'scrollToEnd'> | null>
  offsetY: RefObject<number>
  onMoved?: () => void
  onJumpVisibility: (visible: boolean) => void
}) {
  const { scroll, offsetY, onMoved, onJumpVisibility } = options
  const following = useRef(true)
  const detailOffset = useRef<number | null>(null)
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
    onJumpVisibility(
      metrics.viewportHeight > 0 && !pending.current && podShowsJumpToLatest(metrics)
    )
  }, [metricsNow, onJumpVisibility])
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
    (dockGrew = false) => {
      if (!following.current || podReaderIsScrolling(readerUntil.current, Date.now())) {
        owed.current = following.current
        updateJump()
        return
      }
      owed.current = false
      const metrics = metricsNow()
      const distance = podDistanceFromEnd(metrics)
      cancelEnd()
      // The new padding can be committed before the scroll view reports its taller content.
      if (!dockGrew && distance <= POD_SCROLL_ROUNDING) {
        updateJump()
        return
      }
      pending.current = { fromY: metrics.offsetY, targetY: metrics.offsetY + distance }
      const jump = () => scroll.current?.scrollToEnd({ animated: false })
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
    [cancelEnd, metricsNow, scroll, updateJump]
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
      updateJump()
    },
    [cancelEnd, hold, updateJump]
  )

  const onScroll = useCallback(
    (metrics: PodScrollMetrics) => {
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
        metrics.contentHeight > sizes.current.contentHeight + 1 ||
        metrics.viewportHeight < sizes.current.viewportHeight
      offsetY.current = metrics.offsetY
      sizes.current = {
        contentHeight: metrics.contentHeight,
        viewportHeight: metrics.viewportHeight
      }
      if (movedUp && !podReaderIsScrolling(readerUntil.current, now)) {
        beginReaderScroll(WHEEL_MS)
      }
      // A layout-only scroll event can still report the old end after a detail toggle.
      if (
        detailOffset.current !== null &&
        !dragging.current &&
        Math.abs(metrics.offsetY - detailOffset.current) <= POD_SCROLL_ROUNDING
      ) {
        updateJump()
        onMoved?.()
        return
      }
      detailOffset.current = null
      const step = podFollowStep(
        following.current,
        previousY,
        metrics,
        podReaderIsScrolling(readerUntil.current, now),
        pending.current
      )
      following.current = step.following
      owed.current &&= step.following
      if (pending.current && metrics.offsetY >= pending.current.targetY - POD_SCROLL_ROUNDING) {
        cancelEnd()
      }
      if (step.refollow || (resized && step.following)) {
        followEnd()
      }
      updateJump()
      onMoved?.()
    },
    [offsetY, beginReaderScroll, cancelEnd, followEnd, hold, updateJump, onMoved]
  )

  const scrollProps = useMemo(
    () => ({
      onScrollBeginDrag: () => {
        detailOffset.current = null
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
        if (shouldFollow) {
          followEnd()
        }
        updateJump()
      },
      onContentSizeChange: (_width: number, height: number) => {
        const grew = height > sizes.current.contentHeight + 1
        sizes.current.contentHeight = height
        if (grew) {
          followEnd()
        }
        updateJump()
      }
    }),
    [beginReaderScroll, followEnd, hold, updateJump]
  )

  const leave = useCallback(() => {
    following.current = false
    owed.current = false
    cancelEnd()
    updateJump()
  }, [cancelEnd, updateJump])

  const holdForDetail = useCallback(() => {
    leave()
    detailOffset.current = offsetY.current
  }, [leave, offsetY])

  const jumpToLatest = useCallback(() => {
    detailOffset.current = null
    leave()
    hold(0)
    scroll.current?.scrollToEnd({ animated: true })
  }, [hold, leave, scroll])

  return { followEnd, onScroll, scrollProps, leave, holdForDetail, jumpToLatest }
}
