// A one-line sortable (the group pills, the rows of the groups sheet): the item picked up follows
// the finger along the line in its own place, raised, while the others slide over to make room,
// and its scroll view scrolls itself near the ends. Every decision reads the slots measured when
// the drag began; letting go glides the item into its slot before the new order is committed, in
// the render that drops every slide.
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing } from 'react-native'
import {
  POD_DND_LAND_MS,
  podAutoScrollVelocity,
  podMoved,
  podOverIndex,
  podSequence,
  type PodPoint,
  type PodRect
} from '../core/pod-dnd'
import {
  podFrameLoop,
  podMeasure,
  podScrollFrame,
  podSettleDrag,
  podSlideAll,
  podViewRegistry
} from './pod-dnd-measure'
import { podScroller, type PodScroller } from './pod-scroller'
import { usePodDragSession, type PodDragPress } from './use-pod-drag-session'

type Axis = 'x' | 'y'

type Press = PodDragPress & {
  ids: readonly string[]
  measured: Promise<[Map<string, PodRect>, PodRect | null]>
  scrollAt: number
  drag: Session | null
}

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
  context: string
  enabled: boolean
  axis: Axis
  onPlace: (id: string, index: number) => void
  /** The scroll view the line is in, when another board shares it (the pills' row). */
  scroller?: PodScroller
}) {
  const { axis } = input
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [drag, setDrag] = useState<PodSortDrag | null>(null)
  const [locked, setLocked] = useState(false)
  const items = useMemo(() => podViewRegistry(), [])
  const own = useMemo(() => podScroller(axis), [axis])
  const scroller = input.scroller ?? own
  const { active, clear, owns, bind } = usePodDragSession<Press>(
    JSON.stringify([input.context, input.enabled, input.ids, axis]),
    useCallback(() => {
      setDrag(null)
      setLocked(false)
    }, [])
  )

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
      startOf(axis, viewport) + (scroller.state.size || sizeOf(axis, viewport))
    )
    if (current.velocity === 0) {
      stopScroll(current)
      return
    }
    current.stopScroll ??= podFrameLoop((ms) => {
      if (!podScrollFrame(scroller, current.velocity, ms)) {
        stopScroll(current)
        return false
      }
      evaluate(current)
      return true
    })
  }

  const finish = (press: Press, current: Session, point: PodPoint) => {
    current.pointer = point
    evaluate(current)
    stopScroll(current)
    const over = current.view.over
    const { slides, landing } = slidesFor(current, over)
    current.view = { ...current.view, over, landing: true }
    setDrag(current.view)
    podSlideAll(current.view.slides, slides, current.running)
    const animation = Animated.timing(current.view.move, {
      toValue: vector(axis, landing),
      duration: POD_DND_LAND_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false
    })
    void podSettleDrag(animation, current.running, press.controller.signal).then((landed) => {
      if (!owns(press)) {
        return
      }
      const { ids } = latest.current
      const sameItems =
        ids.length === press.ids.length && ids.every((id, index) => id === press.ids[index])
      clear()
      if (landed && sameItems && over !== current.from) {
        latest.current.onPlace(current.view.id, over)
      }
    })
  }

  const begin = async (press: Press, id: string, point: PodPoint) => {
    setLocked(true)
    const [rects, viewport] = await press.measured
    if (!owns(press)) {
      return
    }
    const from = press.ids.indexOf(id)
    if (from === -1 || rects.size !== press.ids.length) {
      clear()
      return
    }
    const slots = press.ids.map((each) => {
      const rect = rects.get(each)!
      // The slots stay put in the content while the line scrolls.
      return axis === 'x'
        ? { ...rect, x: rect.x + press.scrollAt }
        : { ...rect, y: rect.y + press.scrollAt }
    })
    const view: PodSortDrag = {
      id,
      move: new Animated.ValueXY(),
      slides: new Map(press.ids.map((each) => [each, new Animated.ValueXY()])),
      over: from,
      landing: false
    }
    const current: Session = {
      view,
      from,
      slots,
      start: point,
      scrollAt: press.scrollAt,
      viewport,
      pointer: press.pointer ?? point,
      running: { count: 0 },
      stopScroll: null,
      velocity: 0
    }
    press.drag = current
    press.controller.signal.addEventListener(
      'abort',
      () => {
        stopScroll(current)
        view.move.stopAnimation()
        view.slides.forEach((value) => value.stopAnimation())
      },
      { once: true }
    )
    setDrag(view)
    if (press.release) {
      finish(press, current, press.release)
      return
    }
    evaluate(current)
    edgeScroll(current)
  }

  useLayoutEffect(() =>
    scroller.subscribeBounds(() => {
      const press = active.current
      if (press?.drag && !press.release) {
        edgeScroll(press.drag)
      }
    })
  )

  const sensorFor = (id: string) =>
    bind(
      () => {
        if (!latest.current.enabled) {
          return null
        }
        const controller = new AbortController()
        const { signal } = controller
        const { ids } = latest.current
        return {
          controller,
          ids,
          measured: Promise.all([
            items.measureAll(signal, ids),
            podMeasure(scroller.node.current, signal)
          ]),
          scrollAt: scroller.state.offset,
          pointer: null,
          release: null,
          drag: null
        }
      },
      {
        lift: () => setLocked(true),
        start: (press, point) => void begin(press, id, point),
        move: (press, point) => {
          const current = press.drag
          if (current) {
            current.pointer = point
            evaluate(current)
            edgeScroll(current)
          }
        },
        drop: (press, point) => {
          if (press.drag) {
            finish(press, press.drag, point)
          }
        }
      }
    )

  return { drag, locked, itemRef: items.ref, sensorFor, scroller }
}
