import { useLayoutEffect, useMemo } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'

type PodReadTarget = {
  facade: PodChatFacade
  key: string | null
  request: number
  active: boolean
  /** The newest read's abort: a newer read, a new scope or unmounting stops its repeats. */
  busy: boolean
  reading: AbortController | null
  pending: (() => void) | null
}

export function usePodReadTarget(facade: PodChatFacade, key: string | null): PodReadTarget {
  const target = useMemo<PodReadTarget>(
    () => ({ facade, key, request: 0, active: false, busy: false, reading: null, pending: null }),
    [facade, key]
  )
  useLayoutEffect(() => {
    target.active = true
    return () => {
      target.active = false
      target.request += 1
      target.reading?.abort()
      target.busy = false
      target.reading = null
      target.pending = null
    }
  }, [target])
  return target
}

/** Starts the target's newest read: its request number and the signal that stops it. */
export function beginPodRead(target: PodReadTarget): { mine: number; signal: AbortSignal } {
  target.reading?.abort()
  const reading = new AbortController()
  target.busy = true
  target.reading = reading
  target.pending = null
  target.request += 1
  return { mine: target.request, signal: reading.signal }
}

export function deferPodReload(target: PodReadTarget, reload: () => void): boolean {
  if (!target.busy) {
    return false
  }
  target.pending = reload
  return true
}

export function finishPodRead(target: PodReadTarget, mine: number): void {
  if (target.request !== mine) {
    return
  }
  // A later read or unmount must still cancel background media after the asks arrive.
  target.busy = false
  const pending = target.pending
  target.pending = null
  pending?.()
}
