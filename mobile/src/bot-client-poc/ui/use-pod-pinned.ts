import { useCallback, useMemo } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { movePodPin, podPlacePin, setPodPin } from '../core/pod-bot-list'
import {
  createPodPinnedStore,
  parsePodPinned,
  POD_PINNED_DEMO_STORAGE_KEY,
  podHostPinnedKey,
  type PodPinnedStore
} from '../core/pod-pinned-store'
import { usePodStored } from './use-pod-stored'

function asyncPinnedStore(key: string): PodPinnedStore {
  return {
    ...createPodPinnedStore(AsyncStorage, key),
    load: async () => parsePodPinned(await AsyncStorage.getItem(key))
  }
}

export function podAsyncPinnedStore(hostId: string): PodPinnedStore {
  return asyncPinnedStore(podHostPinnedKey(hostId))
}

export const podDemoPinnedStore = asyncPinnedStore(POD_PINNED_DEMO_STORAGE_KEY)
const EMPTY_PINS: readonly string[] = []

type PinOp =
  | { kind: 'pin'; botId: string; pinned: boolean; known?: ReadonlySet<string> }
  | { kind: 'move'; botId: string; delta: -1 | 1; shown: readonly string[] }
  | {
      kind: 'place'
      botId: string
      index: number
      shown: readonly string[]
      known?: ReadonlySet<string>
    }

function applyPinOp(ids: readonly string[], op: PinOp): readonly string[] {
  switch (op.kind) {
    case 'pin': {
      const next = setPodPin(ids, op.botId, op.pinned, op.known)
      // A refused or repeated pin keeps the very same list: nothing to show or to save.
      return next.length === ids.length && next.every((id, index) => id === ids[index]) ? ids : next
    }
    case 'move': {
      const next = movePodPin(ids, op.botId, op.delta, new Set(op.shown))
      return next.every((id, index) => id === ids[index]) ? ids : next
    }
    case 'place': {
      const next = podPlacePin(ids, op.botId, op.index, new Set([...op.shown, op.botId]), op.known)
      return next.length === ids.length && next.every((id, index) => id === ids[index]) ? ids : next
    }
  }
}

export function usePodPinned(
  store: PodPinnedStore,
  initial: readonly string[] = EMPTY_PINS
): {
  pinnedIds: readonly string[]
  ready: boolean
  toggle: (
    botId: string,
    known?: ReadonlySet<string>,
    readyOnly?: boolean
  ) => readonly string[] | null
  /** Moves a pin one place earlier (-1) or later (1) among the pins on screen (`shown`). */
  move: (botId: string, delta: -1 | 1, shown: readonly string[]) => void
  /**
   * Puts a bot's pin at `index` among the pins on screen (a drag), pinning it if it wasn't; the
   * pins after the change, or null when nothing changed (a full stage, or before the read).
   */
  place: (
    botId: string,
    index: number,
    shown: readonly string[],
    known?: ReadonlySet<string>
  ) => readonly string[] | null
} {
  const { value, ready, change } = usePodStored<readonly string[], PinOp>(
    store,
    initial,
    applyPinOp
  )
  const toggle = useCallback(
    (botId: string, known?: ReadonlySet<string>, readyOnly?: boolean) =>
      change((ids) => ({ kind: 'pin', botId, pinned: !ids.includes(botId), known }), readyOnly),
    [change]
  )
  const move = useCallback(
    (botId: string, delta: -1 | 1, shown: readonly string[]) =>
      change({ kind: 'move', botId, delta, shown }),
    [change]
  )
  const place = useCallback(
    (botId: string, index: number, shown: readonly string[], known?: ReadonlySet<string>) =>
      change({ kind: 'place', botId, index, shown, known }, true),
    [change]
  )
  return useMemo(
    () => ({ pinnedIds: value, ready, toggle, move, place }),
    [value, ready, toggle, move, place]
  )
}
