import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { togglePodPin } from '../core/pod-bot-list'
import {
  createPodPinnedStore,
  parsePodPinned,
  POD_PINNED_DEMO_STORAGE_KEY,
  podHostPinnedKey,
  type PodPinnedStore
} from '../core/pod-pinned-store'

function asyncPinnedStore(key: string): PodPinnedStore {
  return {
    ...createPodPinnedStore(AsyncStorage, key),
    // A read failure must not look like an empty store that is safe to overwrite.
    load: async () => parsePodPinned(await AsyncStorage.getItem(key))
  }
}

export function podAsyncPinnedStore(hostId: string): PodPinnedStore {
  return asyncPinnedStore(podHostPinnedKey(hostId))
}

export const podDemoPinnedStore = asyncPinnedStore(POD_PINNED_DEMO_STORAGE_KEY)
const EMPTY_PINS: readonly string[] = []

type PinOperation = { botId: string; pinned: boolean }
type PinLoad = { status: 'pending'; operations: PinOperation[] } | { status: 'loaded' | 'failed' }
type Pins = { store: PodPinnedStore; ids: readonly string[] }

export function usePodPinned(
  store: PodPinnedStore,
  initial: readonly string[] = EMPTY_PINS
): { pinnedIds: readonly string[]; toggle: (botId: string) => void } {
  const active = useRef<(Pins & { load: PinLoad }) | null>(null)
  const initialIds = useRef(initial)
  const [pins, setPins] = useState<Pins | null>(null)

  useLayoutEffect(() => {
    initialIds.current = initial
  }, [initial])

  useLayoutEffect(() => {
    const defaults = initialIds.current
    const operations: PinOperation[] = []
    const scope: Pins & { load: PinLoad } = {
      store,
      ids: defaults,
      load: { status: 'pending', operations }
    }
    active.current = scope
    setPins({ store, ids: defaults })
    void store.load().then(
      (saved) => {
        scope.load = { status: 'loaded' }
        scope.ids = operations.reduce<readonly string[]>((ids, { botId, pinned }) => {
          return ids.includes(botId) === pinned ? ids : togglePodPin(ids, botId)
        }, saved ?? defaults)
        if (active.current === scope) {
          setPins({ store, ids: scope.ids })
        }
        // Pending edits still belong to this store after a host switch.
        if (operations.length > 0) {
          void store.save(scope.ids)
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

  const toggle = useCallback(
    (botId: string) => {
      const scope = active.current
      if (scope?.store !== store) {
        return
      }
      scope.ids = togglePodPin(scope.ids, botId)
      setPins({ store, ids: scope.ids })
      if (scope.load.status === 'pending') {
        scope.load.operations.push({ botId, pinned: scope.ids.includes(botId) })
      } else if (scope.load.status === 'loaded') {
        void store.save(scope.ids)
      }
    },
    [store]
  )
  return { pinnedIds: pins?.store === store ? pins.ids : initial, toggle }
}
