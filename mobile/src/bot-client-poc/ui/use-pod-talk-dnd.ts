// The talk list's drag board (dnd-kit's sortable, on React Native's own pieces): a pin or a row
// picked up floats over everything under the finger (PodTalkDragOverlay) while it stays mounted
// in its place as a faint ghost; pins on the stage slide aside to make room, and the list scrolls
// itself near its top and bottom edges. Letting go glides the floating copy into its slot, and
// only then is the new order committed, in the same render that drops the slides: nothing jumps.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, LayoutAnimation } from 'react-native'
import { POD_DND_LIFT_SCALE, podAutoScrollStep, type PodPoint, type PodRect } from '../core/pod-dnd'
import type { PodPointerKind } from '../core/pod-dnd-sensor'
import {
  podTalkDrop,
  podTalkPosition,
  podTalkStageGrowth,
  type PodTalkDragItem,
  type PodTalkDrop
} from '../core/pod-talk-dnd'
import type { PodView } from './PodOverlay'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import { podScroller } from './pod-scroller'
import {
  POD_NATIVE_DRIVER,
  podFrameLoop,
  podMeasure,
  podRefHolder as holder,
  podSlideAll,
  podViewRegistry
} from './pod-dnd-measure'
import {
  podLandTalkDrag,
  podNewTalkDrag,
  podReadTalkLayout,
  podTalkEdge,
  podTalkLanding,
  podTalkReflows,
  podTalkReplan,
  podTalkTileSize,
  type PodTalkDragView,
  type PodTalkLayoutRead,
  type PodTalkSession
} from './pod-talk-drag'

export { POD_SHELF, type PodTalkDragView } from './pod-talk-drag'

export function usePodTalkDnd(input: {
  wide: boolean
  pinTotal: number
  /** The pins on the stage, in order. */
  stageIds: readonly string[]
  dockHeight: number
  onDrop: (drop: PodTalkDrop) => void
}) {
  const latest = useRef(input)
  useEffect(() => {
    latest.current = input
  })
  const [drag, setDrag] = useState<PodTalkDragView | null>(null)
  const [locked, setLocked] = useState(false)
  const session = useRef<PodTalkSession | null>(null)
  const sourceRead = useRef<Promise<{ pane: PodRect | null; source: PodRect | null }> | null>(null)
  const layoutRead = useRef<PodTalkLayoutRead | null>(null)
  // The talk list and the group pills' row, as the drag reads and scrolls them.
  const list = useMemo(() => podScroller('y'), [])
  const strip = useMemo(() => podScroller('x'), [])
  const refs = useMemo(
    () => ({
      pane: holder<PodView>(),
      viewport: holder<PodView>(),
      stage: holder<PodView>(),
      pillsRow: holder<PodView>(),
      tiles: podViewRegistry(),
      rows: podViewRegistry(),
      sections: podViewRegistry(),
      pills: podViewRegistry()
    }),
    []
  )

  const readLayout = () =>
    podReadTalkLayout(refs, latest.current.stageIds, latest.current.wide, {
      y: list.state.offset,
      pillsX: strip.state.offset
    })

  const stopScroll = (current: PodTalkSession) => {
    current.stopScroll?.()
    current.stopScroll = null
    current.velocity = 0
  }

  const evaluate = (current: PodTalkSession) => {
    const { layout, view, pointer } = current
    if (!layout) {
      return
    }
    const centre = {
      x: pointer.x - view.grab.x + view.size.width / 2,
      y: pointer.y - view.grab.y + view.size.height / 2
    }
    const next = podTalkPosition({
      layout,
      scrollY: list.state.offset,
      item: view.item,
      pointer,
      centre,
      current: current.position,
      pinTotal: latest.current.pinTotal,
      pillsX: strip.state.offset,
      growth: current.grown
    })
    const moved =
      next.zone !== current.position.zone ||
      JSON.stringify(next.target) !== JSON.stringify(current.position.target)
    current.position = next
    if (!moved) {
      return
    }
    current.view = podTalkReplan(current, next)
    setDrag(current.view)
  }

  const edgeScroll = (current: PodTalkSession) => {
    const edge = podTalkEdge(current, latest.current.dockHeight)
    current.edge = edge.kind
    current.velocity = edge.velocity
    if (current.velocity === 0) {
      stopScroll(current)
      return
    }
    current.stopScroll ??= podFrameLoop((ms) => {
      const target = current.edge === 'strip' ? strip : list
      const next = podAutoScrollStep(target.state.offset, current.velocity, ms, target.max())
      if (next !== target.state.offset) {
        target.scrollTo(next)
        evaluate(current)
      }
    })
  }

  const place = (current: PodTalkSession, point: PodPoint) => {
    current.pointer = point
    const { grab } = current.view
    current.view.position.setValue({
      x: point.x - grab.x - current.pane.x,
      y: point.y - grab.y - current.pane.y
    })
  }

  const finish = (current: PodTalkSession, drop: PodTalkDrop | null) => {
    stopScroll(current)
    const view = { ...current.view, landing: true }
    current.view = view
    setDrag(view)
    // Nothing to do, or a pin that only changes group: it glides back to its own tile and the
    // stage closes back around it.
    const home = drop === null || (view.item.kind === 'pin' && drop.kind === 'assign')
    if (home) {
      podSlideAll(view.slides, new Map(), current.running)
    }
    const to = podTalkLanding(current, home ? null : drop, list.state.offset)
    const growTo =
      home || !drop || !current.layout
        ? 0
        : podTalkStageGrowth(current.layout, view.item, current.position.target)
    const collapse = drop?.kind === 'place-pin' && view.item.kind === 'row'
    const expand = drop?.kind === 'unpin'
    void podLandTalkDrag(view, to, current.running, { growTo, collapse, expand }).then(() => {
      if (session.current !== current) {
        return
      }
      session.current = null
      if (drop) {
        if (podTalkReflows(drop, current.layout)) {
          LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'))
        }
        latest.current.onDrop(drop)
      }
      setDrag(null)
      setLocked(false)
    })
  }

  const begin = async (item: PodTalkDragItem, point: PodPoint, kind: PodPointerKind) => {
    const read = await sourceRead.current
    if (!read?.pane || !read.source || session.current) {
      setLocked(false)
      return
    }
    const { pane, source } = read
    const stageIds = latest.current.stageIds
    const view = podNewTalkDrag({ item, point, kind, pane, source, stageIds })
    const current: PodTalkSession = {
      view,
      layout: null,
      pane,
      source,
      pointer: point,
      position: { zone: view.zone, target: view.target },
      running: { count: 0 },
      stopScroll: null,
      velocity: 0,
      edge: 'list',
      grown: 0
    }
    session.current = current
    setLocked(true)
    setDrag(view)
    Animated.spring(view.pop, {
      toValue: POD_DND_LIFT_SCALE,
      stiffness: 420,
      damping: 30,
      mass: 0.8,
      useNativeDriver: POD_NATIVE_DRIVER
    }).start()
    layoutRead.current ??= readLayout()
    const layout = await layoutRead.current
    if (session.current !== current) {
      return
    }
    current.layout = layout
    if (layout) {
      current.view = {
        ...current.view,
        tile: podTalkTileSize(layout),
        rowHeight: layout.rowHeight ?? current.view.rowHeight
      }
      setDrag(current.view)
    }
    evaluate(current)
    edgeScroll(current)
  }

  const sensorFor = (
    item: PodTalkDragItem,
    node: () => PodView | null | undefined
  ): Pick<
    PodDragSensorConfig,
    'onPressIn' | 'onLift' | 'onUnlift' | 'onDragStart' | 'onDragMove' | 'onDrop' | 'onDragCancel'
  > => ({
    onPressIn: () => {
      layoutRead.current = null
      sourceRead.current = Promise.all([podMeasure(refs.pane.current), podMeasure(node())]).then(
        ([pane, source]) => ({ pane, source })
      )
    },
    onLift: () => {
      setLocked(true)
      layoutRead.current = readLayout()
    },
    onUnlift: () => {
      if (!session.current) {
        setLocked(false)
      }
    },
    onDragStart: (point, kind) => void begin(item, point, kind),
    onDragMove: (point) => {
      const current = session.current
      if (current && !current.view.landing) {
        place(current, point)
        evaluate(current)
        edgeScroll(current)
      }
    },
    onDrop: (point) => {
      const current = session.current
      if (current && !current.view.landing) {
        place(current, point)
        evaluate(current)
        finish(
          current,
          current.layout ? podTalkDrop(current.layout, item, current.position.target) : null
        )
      } else if (!current) {
        setLocked(false)
      }
    },
    onDragCancel: () => {
      const current = session.current
      if (current && !current.view.landing) {
        finish(current, null)
      } else if (!current) {
        setLocked(false)
      }
    }
  })

  /** The incoming row's tile has been laid out: its real height places its slot exactly. */
  const noteTile = (height: number) => {
    const current = session.current
    if (!current?.layout || Math.abs((current.layout.incomingHeight ?? 0) - height) < 0.5) {
      return
    }
    current.layout = { ...current.layout, incomingHeight: height }
    current.view = { ...current.view, tile: { ...current.view.tile, height } }
    current.view = podTalkReplan(current, current.position)
    setDrag(current.view)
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

  return { drag, locked, refs, list, strip, sensorFor, noteTile }
}
