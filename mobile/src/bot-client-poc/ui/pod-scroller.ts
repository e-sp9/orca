// One scroll view as a drag sees it: where it is scrolled to, how long its content is and how much
// of it shows, kept as they change, and a way to scroll it without an animation (the edge scroll).
// The talk list, the group pills and the groups sheet each have one, shared by the view and the
// drag boards that read or move it.
import type { LayoutChangeEvent } from 'react-native'
import type { PodView } from './PodOverlay'
import { podHoldScrollAnchor } from './pod-drag-guard'

type Scrollable = {
  scrollTo: (options: { x?: number; y?: number; animated?: boolean }) => void
  measureInWindow?: PodView['measureInWindow']
}

export function podScroller(axis: 'x' | 'y') {
  const state = { offset: 0, content: 0, size: 0 }
  const node: { current: Scrollable | null } = { current: null }
  const boundsListeners = new Set<() => void>()
  return {
    state,
    subscribeBounds(listener: () => void) {
      boundsListeners.add(listener)
      return () => {
        boundsListeners.delete(listener)
      }
    },
    node,
    max: () => Math.max(0, state.content - state.size),
    scrollTo(offset: number) {
      state.offset = offset
      node.current?.scrollTo(
        axis === 'x' ? { x: offset, animated: false } : { y: offset, animated: false }
      )
    },
    /** Spread on the ScrollView. */
    props: {
      ref: (value: Scrollable | null) => {
        node.current = value
        podHoldScrollAnchor(value)
      },
      scrollEventThrottle: 16,
      onScroll: (event: { nativeEvent: { contentOffset: { x: number; y: number } } }) => {
        const { x, y } = event.nativeEvent.contentOffset
        state.offset = axis === 'x' ? x : y
      },
      onContentSizeChange: (width: number, height: number) => {
        const content = axis === 'x' ? width : height
        if (content !== state.content) {
          state.content = content
          boundsListeners.forEach((listener) => listener())
        }
      },
      onLayout: (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout
        const size = axis === 'x' ? width : height
        if (size !== state.size) {
          state.size = size
          boundsListeners.forEach((listener) => listener())
        }
      }
    }
  }
}

export type PodScroller = ReturnType<typeof podScroller>
