import { useCallback, useLayoutEffect, useRef } from 'react'
import type { PodPoint } from '../core/pod-dnd'
import type { PodPointerKind } from '../core/pod-dnd-sensor'

export type PodDragPress = {
  controller: AbortController
  pointer: PodPoint | null
  release: PodPoint | null
}

export function usePodDragSession<T extends PodDragPress>(context: string, reset: () => void) {
  const active = useRef<T | null>(null)
  const mounted = useRef(false)
  const clear = useCallback(() => {
    const previous = active.current
    active.current = null
    if (previous) {
      previous.controller.abort()
      if (mounted.current) {
        reset()
      }
    }
  }, [reset])

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clear()
    }
  }, [clear])
  useLayoutEffect(() => clear(), [context, clear])

  const owns = (press: T | null): press is T =>
    mounted.current && press !== null && active.current === press

  const bind = (
    read: () => T | null,
    handlers: {
      lift: (press: T) => void
      start: (press: T, point: PodPoint, kind: PodPointerKind) => void
      move: (press: T, point: PodPoint) => void
      drop: (press: T, point: PodPoint) => void
    }
  ) => {
    let press: T | null = null
    const cancel = () => {
      if (owns(press)) {
        clear()
      }
    }
    return {
      onPressIn: () => {
        if (mounted.current && active.current === null) {
          press = read()
          active.current = press
        }
      },
      onPressEnd: cancel,
      onLift: () => {
        if (owns(press)) {
          handlers.lift(press)
        }
      },
      onUnlift: cancel,
      onDragStart: (point: PodPoint, kind: PodPointerKind) => {
        if (owns(press)) {
          handlers.start(press, point, kind)
        }
      },
      onDragMove: (point: PodPoint) => {
        if (owns(press) && !press.release) {
          press.pointer = point
          handlers.move(press, point)
        }
      },
      onDrop: (point: PodPoint) => {
        if (owns(press) && !press.release) {
          press.release = point
          handlers.drop(press, point)
        }
      },
      onDragCancel: cancel
    }
  }
  return { active, clear, owns, bind }
}
