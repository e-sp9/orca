import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { togglePodPin } from '../core/pod-bot-list'
import {
  createPodPinnedStore,
  POD_PINNED_DEMO_STORAGE_KEY,
  podHostPinnedKey,
  type PodPinnedStore
} from '../core/pod-pinned-store'

export function podAsyncPinnedStore(hostId: string): PodPinnedStore {
  return createPodPinnedStore(AsyncStorage, podHostPinnedKey(hostId))
}

export const podDemoPinnedStore = createPodPinnedStore(AsyncStorage, POD_PINNED_DEMO_STORAGE_KEY)
const EMPTY_PINS: readonly string[] = []

export function usePodPinned(
  store: PodPinnedStore,
  initial: readonly string[] = EMPTY_PINS
): { pinnedIds: readonly string[]; toggle: (botId: string) => void } {
  type Pins = { store: PodPinnedStore; ids: readonly string[]; touched: boolean }
  const active = useRef<Pins | null>(null)
  const initialIds = useRef(initial)
  const [pins, setPins] = useState<Pins | null>(null)

  useLayoutEffect(() => {
    initialIds.current = initial
  }, [initial])

  useLayoutEffect(() => {
    const scope: Pins = { store, ids: initialIds.current, touched: false }
    active.current = scope
    setPins({ ...scope })
    void store.load().then((saved) => {
      if (active.current === scope && saved !== null && !scope.touched) {
        scope.ids = saved
        setPins({ ...scope })
      }
    })
    return () => {
      active.current = null
    }
  }, [store])

  const toggle = useCallback(
    (botId: string) => {
      const scope = active.current
      if (scope?.store !== store) {
        return
      }
      scope.touched = true
      scope.ids = togglePodPin(scope.ids, botId)
      setPins({ ...scope })
      void store.save(scope.ids)
    },
    [store]
  )
  return { pinnedIds: pins?.store === store ? pins.ids : initial, toggle }
}
