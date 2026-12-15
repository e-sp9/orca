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
  let follow!: ReturnType<typeof usePodChatFollow>
  function Screen() {
    follow = usePodChatFollow({ scroll, offsetY, onMoved: () => {}, onJumpVisibility: () => {} })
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
  return { follow, at, scrollToEnd }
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
  follow.holdForDetail()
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
