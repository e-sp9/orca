// What every drag board shares: where things are on screen (measured when a drag lifts or
// starts, never during it), a named set of views to measure, the spring that slides items aside,
// and a frame loop for the edge scroll.
import { Animated, Platform } from 'react-native'
import { POD_DND_SPRING, podAutoScrollStep, type PodPoint, type PodRect } from '../core/pod-dnd'
import type { PodView } from './PodOverlay'

/** Opacity and scale run on the UI thread on a phone; the browser has no native driver. */
export const POD_NATIVE_DRIVER = Platform.OS !== 'web'

type PodMeasurable = { measureInWindow?: PodView['measureInWindow'] }

/** Where `node` is on screen, or null when it is gone (or never answers). */
export function podMeasure(
  node: PodMeasurable | null | undefined,
  signal: AbortSignal
): Promise<PodRect | null> {
  const measureInWindow = node?.measureInWindow?.bind(node)
  if (signal.aborted || !measureInWindow) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const complete = (rect: PodRect | null) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      resolve(rect)
    }
    const abort = () => complete(null)
    const timer = setTimeout(abort, 400)
    signal.addEventListener('abort', abort)
    measureInWindow((x, y, width, height) => {
      complete(width > 0 || height > 0 ? { x, y, width, height } : null)
    })
  })
}

/** Views by id, each with a ref callback that stays the same from render to render. */
export function podViewRegistry() {
  const nodes = new Map<string, PodView>()
  const refs = new Map<string, (node: PodView | null) => void>()
  return {
    nodes,
    ref(id: string) {
      let ref = refs.get(id)
      if (!ref) {
        ref = (node: PodView | null) => {
          if (node) {
            nodes.set(id, node)
          } else {
            nodes.delete(id)
          }
        }
        refs.set(id, ref)
      }
      return ref
    },
    async measureAll(signal: AbortSignal, ids?: readonly string[]): Promise<Map<string, PodRect>> {
      const wanted = ids ?? [...nodes.keys()]
      const rects = await Promise.all(wanted.map((id) => podMeasure(nodes.get(id), signal)))
      const found = new Map<string, PodRect>()
      wanted.forEach((id, index) => {
        const rect = rects[index]
        if (rect) {
          found.set(id, rect)
        }
      })
      return found
    }
  }
}

export type PodViewRegistry = ReturnType<typeof podViewRegistry>

/**
 * Slides each item to its place, settling without a bounce. These run on the JS driver on
 * purpose: a drop swaps the slides for the new order in the very render that commits it, which
 * only a JS-driven value can do in one frame (a native one is reset a frame apart from the
 * layout, and the items would jump). `onSettled` runs once every slide started here has stopped.
 */
export function podSlideAll(
  values: ReadonlyMap<string, Animated.ValueXY>,
  slides: ReadonlyMap<string, PodPoint>,
  running: { count: number },
  onSettled?: () => void
): void {
  for (const [id, value] of values) {
    const to = slides.get(id) ?? { x: 0, y: 0 }
    running.count += 1
    Animated.spring(value, { toValue: to, ...POD_DND_SPRING, useNativeDriver: false }).start(() => {
      running.count -= 1
      if (running.count === 0) {
        onSettled?.()
      }
    })
  }
}

/** A frame loop that hands each frame the time since the last; returns how to stop it. */
export function podFrameLoop(onFrame: (ms: number) => boolean): () => void {
  let last: number | null = null
  let frame = requestAnimationFrame(function tick(now) {
    const ms = last === null ? 16 : Math.min(48, now - last)
    last = now
    if (onFrame(ms)) {
      frame = requestAnimationFrame(tick)
    }
  })
  return () => cancelAnimationFrame(frame)
}

export function podScrollFrame(
  scroller: { state: { offset: number }; max: () => number; scrollTo: (offset: number) => void },
  velocity: number,
  ms: number
): boolean {
  const next = podAutoScrollStep(scroller.state.offset, velocity, ms, scroller.max())
  if (next === scroller.state.offset) {
    return false
  }
  scroller.scrollTo(next)
  return true
}

/** Wait for the landing and the slide springs, with one abort path for both. */
export function podSettleDrag(
  animation: Animated.CompositeAnimation,
  running: { count: number },
  signal: AbortSignal
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    let frame: number | null = null
    const abort = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame)
      }
      animation.stop()
      resolve(false)
    }
    signal.addEventListener('abort', abort, { once: true })
    animation.start(({ finished }) => {
      if (signal.aborted) {
        return
      }
      const deadline = Date.now() + 150
      const settle = () => {
        if (finished && running.count > 0 && Date.now() < deadline) {
          frame = requestAnimationFrame(settle)
          return
        }
        signal.removeEventListener('abort', abort)
        resolve(finished)
      }
      settle()
    })
  })
}

/** A ref holder made outside a component (the board keeps its refs in one memo). */
export function podRefHolder<T>(): { current: T | null } {
  return { current: null }
}
