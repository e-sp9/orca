// One draggable item's press, read through the responder system so it works the same on a phone
// and in the web preview: the item takes the touch the moment it starts (so its own Pressable,
// kept for the keyboard and screen readers, never acts on it) but leaves it to a scroll view until
// it lifts, and core/pod-dnd-sensor decides what the press is. A drag handle holds on to the touch
// from the start, so the sheet under it never scrolls instead.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GestureResponderEvent } from 'react-native'
import type { PodPoint } from '../core/pod-dnd'
import {
  POD_SENSOR_IDLE,
  podSensorHoldMs,
  podSensorStep,
  podSensorYields,
  type PodPointerKind,
  type PodSensorEvent
} from '../core/pod-dnd-sensor'
import { podDragGuard } from './pod-drag-guard'

export type PodDragSensorConfig = {
  /** A drag is on offer; without one a hold opens the menu at once, as before. */
  canDrag: boolean
  /** A grip made for dragging: drags after 4dp, with no hold. */
  handle?: boolean
  /** Takes no press at all (a drop is landing, or the row is being renamed). */
  disabled?: boolean
  context?: string
  onPressIn?: () => void
  onPressEnd?: () => void
  onTap?: () => void
  onMenu?: () => void
  onLift?: (point: PodPoint, kind: PodPointerKind) => void
  onUnlift?: () => void
  onDragStart?: (point: PodPoint, kind: PodPointerKind) => void
  onDragMove?: (point: PodPoint) => void
  onDrop?: (point: PodPoint) => void
  onDragCancel?: () => void
}

function pointOf(event: GestureResponderEvent): PodPoint {
  return { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }
}

/** The web preview's mouse; every native touch, and a touch in a browser, is a finger. */
function kindOf(event: GestureResponderEvent): PodPointerKind {
  const native = event.nativeEvent
  const type = 'type' in native ? native.type : undefined
  return typeof type === 'string' && type.startsWith('mouse') ? 'mouse' : 'touch'
}

export function usePodDragSensor(config: PodDragSensorConfig) {
  const latest = useRef(config)
  useLayoutEffect(() => {
    latest.current = config
  })
  const active = useRef(config)
  const state = useRef(POD_SENSOR_IDLE)
  const point = useRef<PodPoint>({ x: 0, y: 0 })
  const kind = useRef<PodPointerKind>('touch')
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [guard] = useState(podDragGuard)
  const [pressed, setPressed] = useState(false)

  const clearHold = () => {
    if (hold.current !== null) {
      clearTimeout(hold.current)
      hold.current = null
    }
  }
  const send = (event: PodSensorEvent) => {
    const before = state.current
    const step = podSensorStep(before, event)
    state.current = step.state
    const handlers = active.current
    if (
      before.phase === 'pressing' &&
      (step.state.phase === 'idle' || step.state.phase === 'ignored')
    ) {
      handlers.onPressEnd?.()
    }
    for (const effect of step.effects) {
      switch (effect) {
        case 'press-in':
          setPressed(true)
          handlers.onPressIn?.()
          break
        case 'press-out':
          setPressed(false)
          break
        case 'tap':
          handlers.onTap?.()
          break
        case 'lift':
          handlers.onLift?.(point.current, kind.current)
          break
        case 'unlift':
          handlers.onUnlift?.()
          break
        case 'menu':
          handlers.onMenu?.()
          break
        case 'drag-start':
          handlers.onDragStart?.(point.current, kind.current)
          break
        case 'drag-move':
          handlers.onDragMove?.(point.current)
          break
        case 'drop':
          handlers.onDrop?.(point.current)
          break
        case 'drag-cancel':
          handlers.onDragCancel?.()
          break
      }
    }
    // The hold counts from the press; it stops once the press is anything but a still press.
    const wait = podSensorHoldMs(state.current)
    if (wait === null) {
      clearHold()
    } else if (event.type === 'down') {
      clearHold()
      hold.current = setTimeout(() => {
        hold.current = null
        send({ type: 'hold' })
      }, wait)
    }
    if (event.type === 'up' || event.type === 'cancel') {
      guard.mark()
    }
  }

  useLayoutEffect(() => {
    if (state.current.phase !== 'idle') {
      send({ type: 'cancel' })
    }
  }, [config.context, config.disabled, config.canDrag, config.handle])

  useLayoutEffect(
    () => () => {
      clearHold()
      const handlers = active.current
      if (state.current.phase === 'dragging') {
        handlers.onDragCancel?.()
      } else if (state.current.phase === 'lifted') {
        handlers.onUnlift?.()
      } else if (state.current.phase === 'pressing') {
        handlers.onPressEnd?.()
      }
      state.current = POD_SENSOR_IDLE
    },
    []
  )

  const responder = useMemo(
    () => ({
      onStartShouldSetResponderCapture: (event: GestureResponderEvent) =>
        !latest.current.disabled && (event.nativeEvent.touches?.length ?? 1) <= 1,
      onStartShouldSetResponder: () => !latest.current.disabled,
      onResponderGrant: (event: GestureResponderEvent) => {
        active.current = latest.current
        point.current = pointOf(event)
        kind.current = kindOf(event)
        send({
          type: 'down',
          kind: kind.current,
          point: point.current,
          handle: latest.current.handle,
          canDrag: latest.current.canDrag
        })
        // A handle keeps the touch from the scroll view under it; anything else lets the scroll
        // view take a finger that moves before the hold.
        return latest.current.handle === true
      },
      onResponderMove: (event: GestureResponderEvent) => {
        point.current = pointOf(event)
        send({ type: 'move', point: point.current })
      },
      onResponderRelease: (event: GestureResponderEvent) => {
        point.current = pointOf(event)
        send({ type: 'up' })
      },
      onResponderTerminate: () => send({ type: 'cancel' }),
      onResponderTerminationRequest: () => podSensorYields(state.current)
    }),
    // `send` reads everything through refs.
    []
  )
  return { pressed, responder, guardRef: guard.ref, guardStyle: guard.style }
}
