import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { PodStore } from '../core/pod-stored'
import { storedEntry, type Change, type Entry, type Snapshot } from '../core/pod-stored-entry'
export type { PodStoredChange } from '../core/pod-stored-entry'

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
