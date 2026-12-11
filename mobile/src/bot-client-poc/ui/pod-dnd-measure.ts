// What every drag board shares: where things are on screen (measured when a drag lifts or
// starts, never during it), a named set of views to measure, the spring that slides items aside,
// and a frame loop for the edge scroll.
import { Animated, Platform } from 'react-native'
import { POD_DND_SPRING, type PodPoint, type PodRect } from '../core/pod-dnd'
import type { PodView } from './PodOverlay'

/** Opacity and scale run on the UI thread on a phone; the browser has no native driver. */
export const POD_NATIVE_DRIVER = Platform.OS !== 'web'

type PodMeasurable = { measureInWindow?: PodView['measureInWindow'] }

/** Where `node` is on screen, or null when it is gone (or never answers). */
export function podMeasure(
  node: PodMeasurable | null | undefined,
  timeoutMs = 400
): Promise<PodRect | null> {
  const measureInWindow = node?.measureInWindow?.bind(node)
  if (!measureInWindow) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    measureInWindow((x, y, width, height) => {
      clearTimeout(timer)
      resolve(width > 0 || height > 0 ? { x, y, width, height } : null)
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
    async measureAll(ids?: readonly string[]): Promise<Map<string, PodRect>> {
      const wanted = ids ?? [...nodes.keys()]
      const rects = await Promise.all(wanted.map((id) => podMeasure(nodes.get(id))))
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
export function podFrameLoop(onFrame: (ms: number) => void): () => void {
  let last: number | null = null
  let frame = requestAnimationFrame(function tick(now) {
    const ms = last === null ? 16 : Math.min(48, now - last)
    last = now
    onFrame(ms)
    frame = requestAnimationFrame(tick)
  })
  return () => cancelAnimationFrame(frame)
}

/** A ref holder made outside a component (the board keeps its refs in one memo). */
export function podRefHolder<T>(): { current: T | null } {
  return { current: null }
}
