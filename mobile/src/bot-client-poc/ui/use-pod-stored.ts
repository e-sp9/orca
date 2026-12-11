import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { PodStore } from '../core/pod-stored'

type Status = 'pending' | 'loaded' | 'failed'
type SaveStatus = 'saved' | 'saving' | 'failed'
type Snapshot<T> = { value: T; status: Status; saveStatus: SaveStatus }

export type PodStoredChange<T, Op> = Op | ((current: T) => Op | null)

type Change<T, Op> = (next: PodStoredChange<T, Op>, readyOnly?: boolean | 'loaded') => T | null
type Entry<T, Op> = {
  snapshot: Snapshot<T>
  change: Change<T, Op>
  reload: () => void
  retrySave: () => void
  whenSaved: () => Promise<boolean>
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
  let saving: Promise<boolean> | null = null

  const release = () => {
    if (entry.snapshot.status !== 'pending' && saving === null && listeners.size === 0) {
      entries.delete(identity)
    }
  }
  const publish = (changes: Partial<Snapshot<T>>) => {
    entry.snapshot = { ...entry.snapshot, ...changes }
    for (const listener of listeners) {
      listener(entry.snapshot)
    }
  }
  const save = (value: T) => {
    const write = async () => {
      try {
        await store.save(value)
        return true
      } catch {
        return false
      }
    }
    const queued = saving ? saving.then(write) : write()
    saving = queued
    publish({ value, saveStatus: 'saving' })
    void queued.then((saved) => {
      if (saving === queued) {
        saving = null
        publish({ saveStatus: saved ? 'saved' : 'failed' })
        release()
      }
    })
  }
  const load = async () => {
    let saved: T | null
    try {
      saved = await store.load()
    } catch {
      operations.length = 0
      publish({ status: 'failed' })
      release()
      return
    }
    const base = saved ?? initial
    const updated = operations.splice(0).reduce(apply, base)
    if (updated !== base) {
      save(updated)
    }
    publish({ value: updated, status: 'loaded' })
    release()
  }
  const entry: Entry<T, Op> = {
    snapshot: { value: initial, status: 'pending', saveStatus: 'saved' },
    change(next, readyOnly) {
      const { value, status } = entry.snapshot
      if ((readyOnly === 'loaded' && status !== 'loaded') || (readyOnly && status === 'pending')) {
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
      } else {
        publish({ value: updated })
      }
      return updated
    },
    reload() {
      if (entry.snapshot.status === 'failed') {
        publish({ status: 'pending' })
        void load()
      }
    },
    retrySave() {
      if (entry.snapshot.saveStatus === 'failed') {
        save(entry.snapshot.value)
      }
    },
    whenSaved: async () => saving ?? entry.snapshot.saveStatus === 'saved',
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
  void load()
  return entry
}

export function usePodStored<T, Op extends object>(
  store: PodStore<T>,
  initial: T,
  apply: (value: T, op: Op) => T
) {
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
  const reload = useCallback(() => {
    if (active.current?.store === store) {
      active.current.entry.reload()
    }
  }, [store])
  const retrySave = useCallback(() => {
    if (active.current?.store === store) {
      active.current.entry.retrySave()
    }
  }, [store])
  const whenSaved = useCallback(async () => {
    const entry = active.current?.store === store ? active.current : null
    return entry !== null && (await entry.entry.whenSaved()) && active.current === entry
  }, [store])
  const snapshot = shown?.store === store ? shown.snapshot : null
  return {
    value: snapshot?.value ?? initial,
    ready: snapshot !== null && snapshot.status !== 'pending',
    status: snapshot?.status ?? 'pending',
    saveStatus: snapshot?.saveStatus ?? 'saved',
    change,
    reload,
    retrySave,
    whenSaved
  }
}
