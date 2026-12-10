// A value PodChat keeps on the phone (pins, avatars, groups), with one rule: a change made before
// the saved value has been read is never written over it. Until the read answers, changes are
// kept as operations and shown at once; when it answers, they are replayed on top of what was
// saved, and only then written. A read that fails leaves storage alone for the session.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { PodStore } from '../core/pod-stored'

type Load<Op> = { status: 'pending'; operations: Op[] } | { status: 'loaded' | 'failed' }
type Scope<T, Op> = { store: PodStore<T>; value: T; load: Load<Op> }

/** An operation, or one worked out from the value as it stands now (null: nothing to do). */
export type PodStoredChange<T, Op> = Op | ((current: T) => Op | null)

function isMaker<T, Op>(change: PodStoredChange<T, Op>): change is (current: T) => Op | null {
  return typeof change === 'function'
}

export function usePodStored<T, Op extends object>(
  store: PodStore<T>,
  initial: T,
  apply: (value: T, op: Op) => T
): { value: T; change: (change: PodStoredChange<T, Op>) => void } {
  const active = useRef<Scope<T, Op> | null>(null)
  const initialValue = useRef(initial)
  const applyOp = useRef(apply)
  const [shown, setShown] = useState<{ store: PodStore<T>; value: T } | null>(null)

  useLayoutEffect(() => {
    initialValue.current = initial
    applyOp.current = apply
  }, [initial, apply])

  useLayoutEffect(() => {
    const defaults = initialValue.current
    const operations: Op[] = []
    const scope: Scope<T, Op> = { store, value: defaults, load: { status: 'pending', operations } }
    active.current = scope
    setShown({ store, value: defaults })
    void store.load().then(
      (saved) => {
        scope.load = { status: 'loaded' }
        scope.value = operations.reduce(applyOp.current, saved ?? defaults)
        if (active.current === scope) {
          setShown({ store, value: scope.value })
        }
        // Pending edits still belong to this store after a host switch.
        if (operations.length > 0) {
          void store.save(scope.value)
        }
      },
      () => {
        scope.load = { status: 'failed' }
      }
    )
    return () => {
      active.current = null
    }
  }, [store])

  const change = useCallback(
    (next: PodStoredChange<T, Op>) => {
      const scope = active.current
      if (scope?.store !== store) {
        return
      }
      const op = isMaker(next) ? next(scope.value) : next
      if (op === null) {
        return
      }
      const value = applyOp.current(scope.value, op)
      if (value === scope.value) {
        return
      }
      scope.value = value
      setShown({ store, value })
      if (scope.load.status === 'pending') {
        scope.load.operations.push(op)
      } else if (scope.load.status === 'loaded') {
        void store.save(value)
      }
    },
    [store]
  )
  return { value: shown?.store === store ? shown.value : initial, change }
}
