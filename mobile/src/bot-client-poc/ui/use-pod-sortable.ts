// A one-line sortable (the group pills, the rows of the groups sheet): the item picked up follows
// the finger along the line in its own place, raised, while the others slide over to make room,
// and its scroll view scrolls itself near the ends. Every decision reads the slots measured when
// the drag began; letting go glides the item into its slot before the new order is committed, in
// the render that drops every slide.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing } from 'react-native'
import {
  POD_DND_LAND_MS,
  podAutoScrollStep,
  podAutoScrollVelocity,
  podMoved,
  podOverIndex,
  podSequence,
  type PodPoint,
  type PodRect
} from '../core/pod-dnd'
import { podFrameLoop, podMeasure, podSlideAll, podViewRegistry } from './pod-dnd-measure'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import { podScroller, type PodScroller } from './pod-scroller'

type Axis = 'x' | 'y'

export type PodSortDrag = {
  id: string
  /** How far the picked-up item has moved from its own place. */
  move: Animated.ValueXY
  slides: ReadonlyMap<string, Animated.ValueXY>
  over: number
  landing: boolean
}

type Session = {
  view: PodSortDrag
  from: number
  /** Each item's slot in the scrolled content, by order. */
  slots: PodRect[]
  start: PodPoint
  scrollAt: number
  viewport: PodRect | null
  pointer: PodPoint
  running: { count: number }
  stopScroll: (() => void) | null
  velocity: number
}

const along = (axis: Axis, point: PodPoint) => (axis === 'x' ? point.x : point.y)
const startOf = (axis: Axis, rect: PodRect) => (axis === 'x' ? rect.x : rect.y)
const sizeOf = (axis: Axis, rect: PodRect) => (axis === 'x' ? rect.width : rect.height)
const vector = (axis: Axis, value: number): PodPoint =>
  axis === 'x' ? { x: value, y: 0 } : { x: 0, y: value }

export function usePodSortable(input: {
  ids: readonly string[]
  axis: Axis
  onPlace: (id: string, index: number) => void
  /** The scroll view the line is in, when another board shares it (the pills' row). */
  scroller?: PodScroller
}) {
  const { axis } = input
  const latest = useRef(input)
  useEffect(() => {
    latest.current = input
  })
  const [drag, setDrag] = useState<PodSortDrag | null>(null)
  const [locked, setLocked] = useState(false)
  const items = useMemo(() => podViewRegistry(), [])
  const own = useMemo(() => podScroller(axis), [axis])
  const scroller = input.scroller ?? own
  const measured = useRef<Promise<{
    rects: Map<string, PodRect>
    viewport: PodRect | null
  }> | null>(null)
  const session = useRef<Session | null>(null)

  const measure = () => {
    measured.current = Promise.all([
      items.measureAll(latest.current.ids),
      podMeasure(scroller.node.current)
    ]).then(([rects, viewport]) => ({ rects, viewport }))
  }

  const stopScroll = (current: Session) => {
    current.stopScroll?.()
    current.stopScroll = null
    current.velocity = 0
  }

  const evaluate = (current: Session) => {
    const shift = along(axis, current.pointer) - along(axis, current.start)
    const travelled = shift + scroller.state.offset - current.scrollAt
    current.view.move.setValue(vector(axis, travelled))
    const own = current.slots[current.from]
    if (!own) {
      return
    }
    const centre = {
      x: own.x + own.width / 2 + (axis === 'x' ? travelled : 0),
      y: own.y + own.height / 2 + (axis === 'y' ? travelled : 0)
    }
    const over = podOverIndex(current.slots, current.view.over, centre, axis) ?? current.from
    if (over === current.view.over) {
      return
    }
    current.view = { ...current.view, over }
    podSlideAll(current.view.slides, slidesFor(current, over).slides, current.running)
    setDrag(current.view)
  }

  /** Where each item goes with the picked-up one at `over`: they pack along the line again. */
  const slidesFor = (current: Session, over: number) => {
    const { ids } = latest.current
    const order = podMoved(ids, current.from, over)
    const byId = new Map(ids.map((id, index) => [id, current.slots[index]]))
    const first = current.slots[0]
    const second = current.slots[1]
    const gap =
      first && second ? startOf(axis, second) - startOf(axis, first) - sizeOf(axis, first) : 0
    const starts = podSequence(
      order.map((id) => {
        const rect = byId.get(id)
        return rect ? sizeOf(axis, rect) : 0
      }),
      first ? startOf(axis, first) : 0,
      gap
    )
    const slides = new Map<string, PodPoint>()
    order.forEach((id, index) => {
      const rect = byId.get(id)
      if (rect && id !== current.view.id) {
        slides.set(id, vector(axis, (starts[index] ?? 0) - startOf(axis, rect)))
      }
    })
    const own = byId.get(current.view.id)
    const landing = own ? (starts[order.indexOf(current.view.id)] ?? 0) - startOf(axis, own) : 0
    return { slides, landing }
  }

  const edgeScroll = (current: Session) => {
    const viewport = current.viewport
    if (!viewport) {
      return
    }
    current.velocity = podAutoScrollVelocity(
      along(axis, current.pointer),
      startOf(axis, viewport),
      startOf(axis, viewport) + sizeOf(axis, viewport)
    )
    if (current.velocity === 0) {
      stopScroll(current)
      return
    }
    current.stopScroll ??= podFrameLoop((ms) => {
      const next = podAutoScrollStep(scroller.state.offset, current.velocity, ms, scroller.max())
      if (next !== scroller.state.offset) {
        scroller.scrollTo(next)
        evaluate(current)
      }
    })
  }

  const finish = (current: Session, commit: boolean) => {
    stopScroll(current)
    const over = commit ? current.view.over : current.from
    const { slides, landing } = slidesFor(current, over)
    current.view = { ...current.view, over, landing: true }
    setDrag(current.view)
    podSlideAll(current.view.slides, slides, current.running)
    Animated.timing(current.view.move, {
      toValue: vector(axis, landing),
      duration: POD_DND_LAND_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false
    }).start(() => {
      const settle = () => {
        if (current.running.count > 0) {
          requestAnimationFrame(settle)
          return
        }
        if (session.current !== current) {
          return
        }
        session.current = null
        if (over !== current.from) {
          latest.current.onPlace(current.view.id, over)
        }
        setDrag(null)
        setLocked(false)
      }
      settle()
    })
  }

  const begin = async (id: string, point: PodPoint) => {
    const read = await measured.current
    const { ids } = latest.current
    const from = ids.indexOf(id)
    if (!read || from === -1 || session.current) {
      setLocked(false)
      return
    }
    const slots = ids.map((each) => {
      const rect = read.rects.get(each) ?? { x: 0, y: 0, width: 0, height: 0 }
      // In the scrolled content: the slots stay put while the line scrolls.
      return axis === 'x'
        ? { ...rect, x: rect.x + scroller.state.offset }
        : { ...rect, y: rect.y + scroller.state.offset }
    })
    const view: PodSortDrag = {
      id,
      move: new Animated.ValueXY(),
      slides: new Map(ids.map((each) => [each, new Animated.ValueXY()])),
      over: from,
      landing: false
    }
    const current: Session = {
      view,
      from,
      slots,
      start: point,
      scrollAt: scroller.state.offset,
      viewport: read.viewport,
      pointer: point,
      running: { count: 0 },
      stopScroll: null,
      velocity: 0
    }
    session.current = current
    setLocked(true)
    setDrag(view)
    evaluate(current)
  }

  useEffect(
    () => () => {
      if (session.current) {
        stopScroll(session.current)
        session.current = null
      }
    },
    []
  )

  const sensorFor = (
    id: string
  ): Pick<
    PodDragSensorConfig,
    'onPressIn' | 'onLift' | 'onUnlift' | 'onDragStart' | 'onDragMove' | 'onDrop' | 'onDragCancel'
  > => ({
    onPressIn: measure,
    onLift: () => setLocked(true),
    onUnlift: () => {
      if (!session.current) {
        setLocked(false)
      }
    },
    onDragStart: (point) => void begin(id, point),
    onDragMove: (point) => {
      const current = session.current
      if (current && !current.view.landing) {
        current.pointer = point
        evaluate(current)
        edgeScroll(current)
      }
    },
    onDrop: () => {
      const current = session.current
      if (current && !current.view.landing) {
        finish(current, true)
      } else if (!current) {
        setLocked(false)
      }
    },
    onDragCancel: () => {
      const current = session.current
      if (current && !current.view.landing) {
        finish(current, false)
      } else if (!current) {
        setLocked(false)
      }
    }
  })

  return { drag, locked, itemRef: items.ref, sensorFor, scroller }
}
