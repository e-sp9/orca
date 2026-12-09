import { describe, expect, it } from 'vitest'
import {
  POD_JUMP_LATEST_AFTER,
  POD_STICK_TO_END,
  POD_READER_DRAG_MS,
  podReaderIsScrolling,
  podDistanceFromEnd,
  podFollowStep,
  podShowsJumpToLatest,
  podSticksToEnd
} from './pod-chat-scroll'

const at = (offsetY: number) => ({ offsetY, viewportHeight: 600, contentHeight: 2000 })
const LEFT = { following: false, refollow: false }

describe('pod chat scroll', () => {
  it('measures the way to the newest row, never below zero', () => {
    expect(podDistanceFromEnd(at(1400))).toBe(0)
    expect(podDistanceFromEnd(at(1000))).toBe(400)
    // An overscroll bounce past the end.
    expect(podDistanceFromEnd(at(1460))).toBe(0)
    expect(
      podDistanceFromEnd({ offsetY: Number.NaN, viewportHeight: 600, contentHeight: 2000 })
    ).toBe(0)
  })

  it('follows new rows only near the end', () => {
    expect(podSticksToEnd(at(1400))).toBe(true)
    expect(podSticksToEnd(at(1400 - POD_STICK_TO_END + 1))).toBe(true)
    expect(podSticksToEnd(at(1400 - POD_STICK_TO_END))).toBe(false)
  })

  it('offers the way back only once scrolled well up, and not for a short chat', () => {
    expect(podShowsJumpToLatest(at(1400))).toBe(false)
    expect(podShowsJumpToLatest(at(1400 - POD_JUMP_LATEST_AFTER))).toBe(false)
    expect(podShowsJumpToLatest(at(1400 - POD_JUMP_LATEST_AFTER - 1))).toBe(true)
    expect(podShowsJumpToLatest({ offsetY: 0, viewportHeight: 600, contentHeight: 400 })).toBe(
      false
    )
  })

  it('updates the latest button when content grows without scrolling and reflows narrower in height', () => {
    const reading = at(1150)
    expect(podShowsJumpToLatest(reading)).toBe(false)
    expect(podShowsJumpToLatest({ ...reading, contentHeight: 2200 })).toBe(true)
    expect(podShowsJumpToLatest({ ...reading, contentHeight: 2070 })).toBe(false)
    expect(podShowsJumpToLatest({ ...reading, contentHeight: 2200, viewportHeight: 730 })).toBe(
      false
    )
  })

  it('keeps following through a queued old position while a jump is pending', () => {
    expect(podFollowStep(true, 1100, at(900), false, { fromY: 900, targetY: 1400 })).toEqual({
      following: true,
      refollow: false
    })
  })

  it('resumes following after a cancelled drag with no end event', () => {
    const started = 1000
    const until = started + POD_READER_DRAG_MS
    expect(podReaderIsScrolling(until, started)).toBe(true)
    expect(podFollowStep(false, 1250, at(1400), podReaderIsScrolling(until, until))).toEqual({
      following: true,
      refollow: false
    })
    expect(
      podFollowStep(
        true,
        1400,
        { ...at(1400), contentHeight: 2250 },
        podReaderIsScrolling(until, until + 1)
      )
    ).toEqual({ following: true, refollow: true })
  })

  describe('podFollowStep', () => {
    it('follows while the view is near the end', () => {
      expect(podFollowStep(false, 0, at(1400), false)).toEqual({ following: true, refollow: false })
      expect(podFollowStep(true, 1400, at(1390), true)).toEqual({
        following: true,
        refollow: false
      })
    })

    it('ends the following when the reader scrolls up, away from the end', () => {
      expect(podFollowStep(true, 1400, at(1100), false)).toEqual(LEFT)
      expect(podFollowStep(false, 1100, at(900), false)).toEqual(LEFT)
    })

    it('ends the following on a drag however slowly it moves, or when its offset is unknown', () => {
      // A slow drag: half a point since the last event.
      expect(podFollowStep(true, 1270.5, at(1270), true)).toEqual(LEFT)
      // The jump to the end brought no scroll event: the last known offset is stale.
      expect(podFollowStep(true, 0, at(1200), true)).toEqual(LEFT)
    })

    it('scrolls to the end again when the content grows under a following chat', () => {
      // A card arrived: the offset stayed, the content is 900 taller.
      const grown = { offsetY: 1400, viewportHeight: 600, contentHeight: 2900 }
      expect(podFollowStep(true, 1400, grown, false)).toEqual({ following: true, refollow: true })
      // The same event on a chat the reader already left changes nothing.
      expect(podFollowStep(false, 1400, grown, false)).toEqual(LEFT)
    })

    it('takes a sub-point shift with no drag for the layout, not the reader', () => {
      const grown = { offsetY: 1399, viewportHeight: 600, contentHeight: 2900 }
      expect(podFollowStep(true, 1400, grown, false)).toEqual({ following: true, refollow: true })
    })

    it('does not follow again while the reader scrolls back down short of the end', () => {
      expect(podFollowStep(false, 900, at(1100), true)).toEqual(LEFT)
      expect(podFollowStep(false, 900, at(1100), false)).toEqual(LEFT)
    })
  })
})
