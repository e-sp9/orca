import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { StyleSheet, View } from 'react-native'
import type { PodTranscript } from '../core/pod-chat-model'
import { PodFade, podFadeStops } from './PodFade'
import { usePodTheme } from './pod-theme'

const stops = podFadeStops(0, 16)

export type PodRevealArrival = NonNullable<PodTranscript['arrival']> & {
  revealing: RefObject<boolean>
}

type Frame = { height: number; opacity: number; edge: number }

// Keep the Markdown mounted through pointer down, release and subsequent host batches.
export function PodReplyReveal({
  children,
  length,
  arrival
}: {
  children: ReactNode
  length: number
  arrival?: PodRevealArrival
}) {
  const theme = usePodTheme()
  const measured = useRef(0)
  const shown = useRef<Frame | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const measure = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    measured.current = event.nativeEvent.layout.height
  }, [])

  useLayoutEffect(() => {
    if (!arrival) {
      if (shown.current) {
        shown.current = null
        setFrame(null)
      }
      return
    }
    const first = !arrival.from && !measured.current && !shown.current
    const origin = shown.current ?? {
      height: measured.current,
      opacity: first ? 0.25 : 1,
      edge: first ? 1 : 0
    }
    // A restored partial answer without a measurement must stay fully visible.
    if (!first && !origin.height && !shown.current) {
      return
    }
    const start = Date.now()
    const duration = first ? Math.min(800, 250 + length * 2) : 180
    const draw = (next: Frame | null) => {
      shown.current = next
      arrival.revealing.current = next !== null
      setFrame(next)
    }
    draw(origin)
    let request: number
    const tick = () => {
      const elapsed = Math.max(0, Date.now() - start)
      const fraction = Math.min(1, elapsed / duration)
      const height = measured.current
      if (fraction === 1 || (height > 0 && height < origin.height)) {
        draw(null)
        return
      }
      const visible = origin.height + (height - origin.height) * fraction * (1.4 - 0.4 * fraction)
      draw({
        height: visible,
        edge: Math.min(1, (visible - origin.height) / 16, (height - visible) / 16),
        opacity: Math.min(1, origin.opacity + elapsed / 240)
      })
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(request)
      arrival.revealing.current = false
    }
  }, [arrival, length])

  const active = arrival && frame
  return (
    <View
      collapsable={false}
      style={active ? { height: Math.max(1, active.height), overflow: 'hidden' } : undefined}
    >
      <View onLayout={measure} style={{ flexShrink: 0, opacity: active?.opacity ?? 1 }}>
        {children}
      </View>
      {active ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: active.edge }]}>
          <PodFade id="pod-reply-edge" edge="bottom" color={theme.bg} stops={stops} />
        </View>
      ) : null}
    </View>
  )
}
