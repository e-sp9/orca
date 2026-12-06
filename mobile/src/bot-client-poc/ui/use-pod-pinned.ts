// The pinned row, kept across restarts in AsyncStorage (localStorage on the web preview).
import { useCallback, useEffect, useRef, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { togglePodPin } from '../core/pod-bot-list'
import {
  createPodPinnedStore,
  POD_PINNED_DEMO_STORAGE_KEY,
  type PodPinnedStore
} from '../core/pod-pinned-store'

export const podAsyncPinnedStore: PodPinnedStore = createPodPinnedStore(AsyncStorage)
/** The demo host's own pins: a demo never touches the paired desktop's. */
export const podDemoPinnedStore: PodPinnedStore = createPodPinnedStore(
  AsyncStorage,
  POD_PINNED_DEMO_STORAGE_KEY
)

export function usePodPinned(
  store: PodPinnedStore,
  initial: readonly string[] = []
): { pinnedIds: readonly string[]; toggle: (botId: string) => void } {
  const [pinnedIds, setPinnedIds] = useState<readonly string[]>(initial)
  // A pin made before the saved list loads wins over it.
  const touched = useRef(false)
  useEffect(() => {
    let live = true
    void store.load().then((saved) => {
      if (live && saved !== null && !touched.current) {
        setPinnedIds(saved)
      }
    })
    return () => {
      live = false
    }
  }, [store])
  const toggle = useCallback(
    (botId: string) => {
      touched.current = true
      setPinnedIds((previous) => {
        const next = togglePodPin(previous, botId)
        void store.save(next)
        return next
      })
    },
    [store]
  )
  return { pinnedIds, toggle }
}
