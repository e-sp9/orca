import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'
import type { ScrollViewInstance, View } from 'react-native'
import { createPodImageViewport } from '../core/pod-image-viewport'

export function usePodImageViewport(
  scroll: RefObject<ScrollViewInstance | null>,
  header: number,
  dock: number,
  visible = true
) {
  const viewport = useMemo(() => createPodImageViewport(), [])
  useLayoutEffect(() => viewport.cover(header, dock), [viewport, header, dock])
  const frame = useRef<number | null>(null)
  useLayoutEffect(
    () => () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        frame.current = null
      }
    },
    []
  )
  return useMemo(
    () => ({
      scroll,
      visible,
      viewport,
      layout() {
        if (frame.current === null) {
          frame.current = requestAnimationFrame(() => {
            frame.current = null
            viewport.measure()
          })
        }
      }
    }),
    [scroll, viewport, visible]
  )
}

export const PodImageViewportContext = createContext<ReturnType<typeof usePodImageViewport> | null>(
  null
)

export function usePodImageSlot() {
  const context = useContext(PodImageViewportContext)
  const ref = useRef<React.ComponentRef<typeof View>>(null)
  const [active, setActive] = useState<typeof context>(null)
  useLayoutEffect(() => {
    if (!context?.visible) {
      return
    }
    const stop = context.viewport.watch(
      (report) => {
        const content = context.scroll.current?.getInnerViewRef()
        if (content) {
          ref.current?.measureLayout(content, (_x, y, _width, height) => report(y, height))
        }
      },
      (show) => setActive(show ? context : null)
    )
    context.layout()
    return () => stop()
  }, [context])
  return { ref, active: !context || active === context, onLayout: context?.layout }
}
