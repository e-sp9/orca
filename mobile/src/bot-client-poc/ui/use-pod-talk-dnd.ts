// The talk list's drag board (dnd-kit's sortable, on React Native's own pieces): a pin or a row
// picked up floats over everything under the finger (PodTalkDragOverlay) while it stays mounted
// in its place as a faint ghost; pins on the stage slide aside to make room, and the list scrolls
// itself near its top and bottom edges. Letting go glides the floating copy into its slot, and
// only then is the new order committed, in the same render that drops the slides: nothing jumps.
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, LayoutAnimation } from 'react-native'
import type { PodPoint, PodRect } from '../core/pod-dnd'
import type { PodPointerKind } from '../core/pod-dnd-sensor'
import type { PodListSection } from '../core/pod-group-view'
import { podTalkDrop, type PodTalkDragItem, type PodTalkDrop } from '../core/pod-talk-dnd'
import type { PodView } from './PodOverlay'
import { podScroller } from './pod-scroller'
import {
  podFrameLoop,
  podMeasure,
  podScrollFrame,
  podRefHolder as holder,
  podViewRegistry
} from './pod-dnd-measure'
import {
  podEvaluateTalkDrag,
  podNewTalkDrag,
  podPlaceTalkDrag,
  podRaiseTalkDrag,
  podStopTalkDrag,
  podTalkEdge,
  podTalkReplan,
  podTalkTileSize,
  type PodTalkDragView,
  type PodTalkSession
} from './pod-talk-drag'
import { podLandTalkDrag, podTalkReflows } from './pod-talk-drag-landing'
import { podReadTalkLayout, type PodTalkLayoutRead } from './pod-talk-drag-layout'
import { usePodDragSession, type PodDragPress } from './use-pod-drag-session'
import { usePodTalkSectionOrder } from './use-pod-talk-section-order'

type Press = PodDragPress & {
  source: Promise<[PodRect | null, PodRect | null]>
  stageIds: readonly string[]
  layout: PodTalkLayoutRead | null
  drag: PodTalkSession | null
  tileHeight: number | null
}

export { type PodTalkDragView } from './pod-talk-drag'
export { POD_SHELF } from './pod-talk-drag-layout'
export function usePodTalkDnd(input: {
  context: string
  sections: readonly PodListSection[]
  enabled: boolean
  wide: boolean
  pinTotal: number
  /** The pins on the stage, in order. */
  stageIds: readonly string[]
  dockHeight: number
  onDrop: (drop: PodTalkDrop) => void
}) {
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [drag, setDrag] = useState<PodTalkDragView | null>(null)
  const { context, sections, locked, lock, unlock } = usePodTalkSectionOrder(input)
  const { active, clear, owns, bind } = usePodDragSession<Press>(
    JSON.stringify([context, input.enabled, input.stageIds, input.pinTotal]),
    useCallback(() => {
      setDrag(null)
      unlock()
    }, [unlock])
  )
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

  const readLayout = (press: Press) =>
    podReadTalkLayout(
      refs,
      press.stageIds,
      latest.current.wide,
      { y: list.state.offset, pillsX: strip.state.offset },
      press.controller.signal
    )

  const stopScroll = (current: PodTalkSession) => {
    current.stopScroll?.()
    current.stopScroll = null
    current.velocity = 0
  }

  const evaluate = (current: PodTalkSession) => {
    const view = podEvaluateTalkDrag(
      current,
      list.state.offset,
      strip.state.offset,
      latest.current.pinTotal
    )
    if (view) {
      setDrag(view)
    }
  }

  const edgeScroll = (current: PodTalkSession) => {
    const edge = podTalkEdge(current, latest.current.dockHeight, list.state.size, strip.state.size)
    current.edge = edge.kind
    current.velocity = edge.velocity
    if (current.velocity === 0) {
      stopScroll(current)
      return
    }
    current.stopScroll ??= podFrameLoop((ms) => {
      const target = current.edge === 'strip' ? strip : list
      if (!podScrollFrame(target, current.velocity, ms)) {
        stopScroll(current)
        return false
      }
      evaluate(current)
      return true
    })
  }

  const finish = (press: Press, current: PodTalkSession, drop: PodTalkDrop | null) => {
    stopScroll(current)
    const view = { ...current.view, landing: true }
    current.view = view
    setDrag(view)
    void podLandTalkDrag(current, drop, list.state.offset, press.controller.signal).then(
      (landed) => {
        if (!owns(press)) {
          return
        }
        const ids = latest.current.stageIds
        const measuredIds = current.layout?.stage?.ids ?? []
        const sameStage =
          ids.length === measuredIds.length && ids.every((id, index) => id === measuredIds[index])
        clear()
        if (landed && drop && sameStage) {
          if (podTalkReflows(drop, current.layout)) {
            LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'))
          }
          latest.current.onDrop(drop)
        }
      }
    )
  }

  const dropAt = (press: Press, current: PodTalkSession, point: PodPoint) => {
    podPlaceTalkDrag(current, point)
    evaluate(current)
    const drop = current.layout
      ? podTalkDrop(current.layout, current.view.item, current.position.target)
      : null
    finish(press, current, drop)
  }

  const begin = async (
    press: Press,
    item: PodTalkDragItem,
    point: PodPoint,
    kind: PodPointerKind
  ) => {
    const layoutRead = (press.layout ??= readLayout(press))
    lock(latest.current)
    const [pane, source] = await press.source
    if (!owns(press)) {
      return
    }
    if (!pane || !source) {
      clear()
      return
    }
    const view = podNewTalkDrag({ item, point, kind, pane, source, stageIds: press.stageIds })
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
    press.drag = current
    press.controller.signal.addEventListener(
      'abort',
      () => {
        stopScroll(current)
        podStopTalkDrag(view)
      },
      { once: true }
    )
    setDrag(view)
    podRaiseTalkDrag(view)
    const layout = await layoutRead
    if (!owns(press)) {
      return
    }
    if (!layout) {
      clear()
      return
    }
    current.layout =
      press.tileHeight === null ? layout : { ...layout, incomingHeight: press.tileHeight }
    current.view = {
      ...current.view,
      tile: {
        ...podTalkTileSize(layout),
        ...(press.tileHeight === null ? {} : { height: press.tileHeight })
      },
      rowHeight: layout.rowHeight ?? current.view.rowHeight
    }
    setDrag(current.view)
    if (press.release) {
      dropAt(press, current, press.release)
      return
    }
    podPlaceTalkDrag(current, press.pointer ?? point)
    evaluate(current)
    edgeScroll(current)
  }

  const sensorFor = (item: PodTalkDragItem, node: () => PodView | null | undefined) =>
    bind(
      () => {
        if (!latest.current.enabled) {
          return null
        }
        const controller = new AbortController()
        const { signal } = controller
        return {
          controller,
          source: Promise.all([podMeasure(refs.pane.current, signal), podMeasure(node(), signal)]),
          stageIds: latest.current.stageIds,
          layout: null,
          drag: null,
          pointer: null,
          tileHeight: null,
          release: null
        }
      },
      {
        lift: (press) => {
          lock(latest.current)
          press.layout = readLayout(press)
        },
        start: (press, point, kind) => void begin(press, item, point, kind),
        move: (press, point) => {
          const current = press.drag
          if (current) {
            podPlaceTalkDrag(current, point)
            evaluate(current)
            edgeScroll(current)
          }
        },
        drop: (press, point) => {
          if (press.drag?.layout) {
            dropAt(press, press.drag, point)
          }
        }
      }
    )

  /** The incoming row's tile has been laid out: its real height places its slot exactly. */
  const noteTile = (position: Animated.ValueXY, height: number) => {
    const press = active.current
    const current = press?.drag
    if (!press || current?.view.position !== position || press.release) {
      return
    }
    press.tileHeight = height
    if (
      !current?.layout ||
      current.view.landing ||
      Math.abs((current.layout.incomingHeight ?? 0) - height) < 0.5
    ) {
      return
    }
    current.layout = { ...current.layout, incomingHeight: height }
    current.view = { ...current.view, tile: { ...current.view.tile, height } }
    current.view = podTalkReplan(current, current.position)
    setDrag(current.view)
  }

  useLayoutEffect(() => {
    const restart = () => {
      const press = active.current
      if (press?.drag?.layout && !press.release) {
        edgeScroll(press.drag)
      }
    }
    const stopList = list.subscribeBounds(restart)
    const stopStrip = strip.subscribeBounds(restart)
    return () => {
      stopList()
      stopStrip()
    }
  })

  return { drag, locked, context, sections, refs, list, strip, sensorFor, noteTile }
}
