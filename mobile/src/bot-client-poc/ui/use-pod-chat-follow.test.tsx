import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POD_READER_DRAG_MS } from '../core/pod-chat-scroll'
import { usePodChatFollow } from './use-pod-chat-follow'

let tree: ReactTestRenderer | undefined
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
})
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const VIEWPORT = 600

/** A chat at its newest row: 2000 of content in a 600 view, following. */
function mountAtEnd() {
  const scrollToEnd = vi.fn()
  const scroll = { current: { scrollToEnd } }
  const offsetY = { current: 0 }
  const revealing = { current: false }
  const onJumpVisibility = vi.fn()
  let follow!: ReturnType<typeof usePodChatFollow>
  function Screen() {
    follow = usePodChatFollow({
      scroll,
      offsetY,
      revealing,
      onReaderScroll: () => {
        revealing.current = false
      },
      onJumpVisibility
    })
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  const at = (y: number, contentHeight: number) =>
    follow.onScroll({ offsetY: y, viewportHeight: VIEWPORT, contentHeight })
  follow.scrollProps.onLayout({ nativeEvent: { layout: { height: VIEWPORT } } })
  follow.scrollProps.onContentSizeChange(0, 2000)
  at(1400, 2000)
  vi.advanceTimersByTime(1000)
  scrollToEnd.mockClear()
  return { follow, at, scrollToEnd, revealing, onJumpVisibility }
}

it.each(['size first', 'scroll first', 'no scroll'])(
  'follows a short reply after the dock shrinks (%s)',
  (order) => {
    const { follow, at, scrollToEnd } = mountAtEnd()
    follow.followEnd(true)
    if (order === 'scroll first') {
      at(1100, 1700)
    }
    follow.scrollProps.onContentSizeChange(0, 1700)
    if (order === 'size first') {
      at(1100, 1700)
    }
    scrollToEnd.mockClear()
    follow.scrollProps.onContentSizeChange(0, 1740)
    expect(scrollToEnd).toHaveBeenCalled()
  }
)

it('aligns the last line even if a native scroll reported its new height first', () => {
  const { follow, at, scrollToEnd } = mountAtEnd()
  at(1100, 1700)
  at(1123, 1723)
  scrollToEnd.mockClear()
  follow.scrollProps.onContentSizeChange(0, 1723)
  expect(scrollToEnd).toHaveBeenCalled()
})

it('keeps following when the first layout shifts the scroll anchor before the dock is measured', () => {
  const { at, scrollToEnd } = mountAtEnd()
  at(1398, 2046)
  at(1398, 2338)
  vi.advanceTimersByTime(500)
  expect(scrollToEnd).toHaveBeenCalled()
})

it('holds a slow, long drag for as long as its scroll events keep coming', () => {
  const { follow, at, scrollToEnd } = mountAtEnd()
  follow.scrollProps.onScrollBeginDrag()
  // A point every 3.5 seconds: three events take the drag well past the first hold.
  for (let step = 1; step <= 3; step += 1) {
    vi.advanceTimersByTime(3500)
    at(1400 - step, 2000)
  }
  // A reply grows under the finger: the chat owes a scroll to the end, and does not take it.
  follow.scrollProps.onContentSizeChange(0, 2400)
  expect(scrollToEnd).not.toHaveBeenCalled()
  vi.advanceTimersByTime(POD_READER_DRAG_MS - 100)
  expect(scrollToEnd).not.toHaveBeenCalled()
  // No scroll event for the whole hold: the drag is over (its end never arrived), so the chat
  // goes to its newest row.
  vi.advanceTimersByTime(200)
  expect(scrollToEnd).toHaveBeenCalled()
})

it("lets go on the drag's own end, and stops extending the hold after it", () => {
  const { follow, at, scrollToEnd } = mountAtEnd()
  follow.scrollProps.onScrollBeginDrag()
  vi.advanceTimersByTime(3000)
  at(1399, 2000)
  follow.scrollProps.onScrollEndDrag()
  follow.scrollProps.onMomentumScrollEnd()
  // The glide's late scroll event is no drag: it must not hold the chat again.
  at(1399, 2000)
  follow.scrollProps.onContentSizeChange(0, 2400)
  expect(scrollToEnd).toHaveBeenCalled()
})

it('still gives up a drag whose end never arrives and that sends nothing more', () => {
  const { follow, scrollToEnd } = mountAtEnd()
  follow.scrollProps.onScrollBeginDrag()
  follow.scrollProps.onContentSizeChange(0, 2400)
  vi.advanceTimersByTime(POD_READER_DRAG_MS - 1)
  expect(scrollToEnd).not.toHaveBeenCalled()
  vi.advanceTimersByTime(2)
  expect(scrollToEnd).toHaveBeenCalled()
})

it('holds the same offset when an expanded card grows at the end of the chat', () => {
  const { follow, at, scrollToEnd } = mountAtEnd()
  follow.holdAtOffset()
  at(1400, 2000)
  follow.scrollProps.onContentSizeChange(0, 2400)
  at(1400, 2400)
  expect(scrollToEnd).not.toHaveBeenCalled()
  follow.jumpToLatest()
  at(1800, 2400)
  scrollToEnd.mockClear()
  follow.scrollProps.onContentSizeChange(0, 2600)
  expect(scrollToEnd).toHaveBeenCalled()
})

it('follows each revealing layout without scheduling scroll retries', () => {
  const { follow, revealing, scrollToEnd } = mountAtEnd()
  revealing.current = true
  follow.scrollProps.onContentSizeChange(0, 2040)
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })
  expect(vi.getTimerCount()).toBe(0)
})

it('holds the reading position after a reveal is touched until the reader returns to the end', () => {
  const { follow, at, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
  revealing.current = true
  follow.scrollProps.onContentSizeChange(0, 2040)
  scrollToEnd.mockClear()
  follow.onReplyTouch()
  at(1400, 2040)
  follow.scrollProps.onContentSizeChange(0, 2600)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  vi.advanceTimersByTime(401)
  expect(scrollToEnd).not.toHaveBeenCalled()

  follow.scrollProps.onScrollBeginDrag()
  at(2000, 2600)
  follow.scrollProps.onMomentumScrollEnd()
  vi.advanceTimersByTime(0)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
  follow.scrollProps.onContentSizeChange(0, 2640)
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })
})

it('offers a jump as soon as a touched reveal grows 150px and keeps it as more rows arrive', () => {
  const { follow, at, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
  revealing.current = true
  follow.scrollProps.onContentSizeChange(0, 2040)
  at(1440, 2040)
  scrollToEnd.mockClear()
  follow.onReplyTouch()

  follow.scrollProps.onContentSizeChange(0, 2190)
  expect(scrollToEnd).not.toHaveBeenCalled()
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  onJumpVisibility.mockClear()
  follow.scrollProps.onContentSizeChange(0, 2350)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  follow.scrollProps.onContentSizeChange(0, 2550)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  expect(onJumpVisibility).not.toHaveBeenCalledWith(false)
  expect(scrollToEnd).not.toHaveBeenCalled()
})

it.each([60, 200])(
  'offers a jump when %ipx arrive after a touch with no remaining layout',
  (added) => {
    const { follow, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
    revealing.current = true
    follow.onReplyTouch()
    expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
    follow.scrollProps.onContentSizeChange(0, 2000 + added)
    expect(scrollToEnd).not.toHaveBeenCalled()
    expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  }
)

it.each([0, 24])('resumes following without a scroll when a touched layout grows %ipx', (added) => {
  const { follow, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
  revealing.current = true
  follow.onReplyTouch()
  follow.scrollProps.onContentSizeChange(0, 2000 + added)
  vi.advanceTimersByTime(401)
  expect(scrollToEnd).not.toHaveBeenCalled()
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)

  follow.scrollProps.onContentSizeChange(0, 2200 + added)
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
})

it('keeps the jump while dragging after a reveal touch and restores the usual threshold at the end', () => {
  const { follow, at, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
  revealing.current = true
  follow.onReplyTouch()
  follow.scrollProps.onContentSizeChange(0, 2150)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)

  onJumpVisibility.mockClear()
  follow.scrollProps.onScrollBeginDrag()
  at(1390, 2150)
  at(1500, 2150)
  at(1490, 2150)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  expect(onJumpVisibility).not.toHaveBeenCalledWith(false)
  at(1550, 2150)
  follow.scrollProps.onMomentumScrollEnd()
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
  follow.scrollProps.onContentSizeChange(0, 2210)
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })

  at(1610, 2210)
  follow.scrollProps.onScrollBeginDrag()
  at(1290, 2210)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
  at(1289, 2210)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
})

it('clears the touch hold when jumping to the latest row and follows the next row', () => {
  const { follow, at, revealing, scrollToEnd, onJumpVisibility } = mountAtEnd()
  revealing.current = true
  follow.onReplyTouch()
  follow.scrollProps.onContentSizeChange(0, 2150)
  expect(onJumpVisibility).toHaveBeenLastCalledWith(true)
  follow.jumpToLatest()
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: true })
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)

  at(1550, 2150)
  scrollToEnd.mockClear()
  follow.scrollProps.onContentSizeChange(0, 2210)
  expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })
  expect(onJumpVisibility).toHaveBeenLastCalledWith(false)
})

it.each([500, 1300])(
  'resumes after folding only when the viewport reaches the end from %i',
  (y) => {
    const { follow, at, scrollToEnd } = mountAtEnd()
    follow.scrollProps.onScrollBeginDrag()
    at(y, 2000)
    follow.scrollProps.onScrollEndDrag()
    follow.scrollProps.onMomentumScrollEnd()
    vi.advanceTimersByTime(1000)
    scrollToEnd.mockClear()
    follow.scrollProps.onContentSizeChange(0, 1700)
    at(Math.min(y, 1100), 1700)
    follow.scrollProps.onContentSizeChange(0, 2000)
    expect(scrollToEnd.mock.calls.length > 0).toBe(y === 1300)
  }
)
