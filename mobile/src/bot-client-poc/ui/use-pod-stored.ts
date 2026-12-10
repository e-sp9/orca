import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { PodStore } from '../core/pod-stored'

type Status = 'pending' | 'loaded' | 'failed'
type Snapshot<T> = { value: T; status: Status }

export type PodStoredChange<T, Op> = Op | ((current: T) => Op | null)

type Change<T, Op> = (next: PodStoredChange<T, Op>, readyOnly?: boolean) => T | null
type Entry<T, Op> = {
  snapshot: Snapshot<T>
  change: Change<T, Op>
  subscribe: (listener: (snapshot: Snapshot<T>) => void) => () => void
}

const entries = new WeakMap<object, unknown>()

function storedEntry<T, Op extends object>(
  store: PodStore<T>,
  initial: T,
  apply: (value: T, op: Op) => T
): Entry<T, Op> {
  const identity = store.identity ?? store
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Each storage key has one codec and operation type.
  const existing = entries.get(identity) as Entry<T, Op> | undefined
  if (existing) {
    return existing
  }
  const listeners = new Set<(snapshot: Snapshot<T>) => void>()
  const operations: Op[] = []
  let saving: Promise<void> | null = null

  const release = () => {
    if (entry.snapshot.status !== 'pending' && saving === null && listeners.size === 0) {
      entries.delete(identity)
    }
  }
  const save = (value: T) => {
    const write = () => store.save(value).catch(() => {})
    const queued = saving ? saving.then(write) : write()
    saving = queued
    void queued.then(() => {
      if (saving === queued) {
        saving = null
        release()
      }
    })
  }
  const publish = (value: T, status: Status) => {
    entry.snapshot = { value, status }
    for (const listener of listeners) {
      listener(entry.snapshot)
    }
  }
  const entry: Entry<T, Op> = {
    snapshot: { value: initial, status: 'pending' },
    change(next, readyOnly) {
      const { value, status } = entry.snapshot
      if (readyOnly && status === 'pending') {
        return null
      }
      const op = typeof next === 'function' ? next(value) : next
      if (op === null) {
        return null
      }
      const updated = apply(value, op)
      if (status === 'pending') {
        operations.push(op)
      }
      if (updated === value) {
        return null
      }
      if (status === 'loaded') {
        save(updated)
      }
      publish(updated, status)
      return updated
    },
    subscribe(listener) {
      listeners.add(listener)
      listener(entry.snapshot)
      return () => {
        listeners.delete(listener)
        release()
      }
    }
  }

  entries.set(identity, entry)
  void store.load().then(
    (saved) => {
      const base = saved ?? initial
      const updated = operations.splice(0).reduce(apply, base)
      if (updated !== base) {
        save(updated)
      }
      publish(updated, 'loaded')
      release()
    },
    () => {
      operations.length = 0
      publish(entry.snapshot.value, 'failed')
      release()
    }
  )
  return entry
}

export function usePodStored<T, Op extends object>(
  store: PodStore<T>,
  initial: T,
  apply: (value: T, op: Op) => T
): { value: T; ready: boolean; change: Change<T, Op> } {
  const active = useRef<{ store: PodStore<T>; entry: Entry<T, Op> } | null>(null)
  const defaults = useRef({ initial, apply })
  const [shown, setShown] = useState<{ store: PodStore<T>; snapshot: Snapshot<T> } | null>(null)

  useLayoutEffect(() => {
    defaults.current = { initial, apply }
  }, [initial, apply])

  useLayoutEffect(() => {
    const entry = storedEntry(store, defaults.current.initial, defaults.current.apply)
    active.current = { store, entry }
    const unsubscribe = entry.subscribe((snapshot) => setShown({ store, snapshot }))
    return () => {
      active.current = null
      unsubscribe()
    }
  }, [store])

  const change = useCallback<Change<T, Op>>(
    (next, readyOnly) =>
      active.current?.store === store ? active.current.entry.change(next, readyOnly) : null,
    [store]
  )
  const snapshot = shown?.store === store ? shown.snapshot : null
  return {
    value: snapshot?.value ?? initial,
    ready: snapshot !== null && snapshot.status !== 'pending',
    change
  }
}
