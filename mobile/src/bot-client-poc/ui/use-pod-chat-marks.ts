// The chats this phone hid and the side chats it keeps open as tabs, per host (the demo host's under
// keys of its own). Both go through usePodStored, so a change made before the saved marks load is
// applied on top of them and each key's writes go out in order.
import { useMemo } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  applyPodHiddenChatsOp,
  applyPodOpenSubchatsOp,
  createPodChatMarkStore,
  POD_CHAT_MARKS_EMPTY,
  POD_HIDDEN_CHATS_DEMO_STORAGE_KEY,
  POD_HIDDEN_CHATS_STORAGE_KEY,
  POD_OPEN_SUBCHATS_DEMO_STORAGE_KEY,
  POD_OPEN_SUBCHATS_STORAGE_KEY,
  podHostChatMarksKey,
  type PodChatMarkOp,
  type PodChatMarks
} from '../core/pod-chat-marks'
import type { PodStore } from '../core/pod-stored'
import { usePodStored } from './use-pod-stored'

export type PodChatMarkStores = { hidden: PodStore<PodChatMarks>; kept: PodStore<PodChatMarks> }

export function podAsyncChatMarkStores(hostId: string): PodChatMarkStores {
  return {
    hidden: createPodChatMarkStore(
      AsyncStorage,
      podHostChatMarksKey(POD_HIDDEN_CHATS_STORAGE_KEY, hostId)
    ),
    kept: createPodChatMarkStore(
      AsyncStorage,
      podHostChatMarksKey(POD_OPEN_SUBCHATS_STORAGE_KEY, hostId)
    )
  }
}

export function podDemoChatMarkStores(): PodChatMarkStores {
  return {
    hidden: createPodChatMarkStore(AsyncStorage, POD_HIDDEN_CHATS_DEMO_STORAGE_KEY),
    kept: createPodChatMarkStore(AsyncStorage, POD_OPEN_SUBCHATS_DEMO_STORAGE_KEY)
  }
}

export type PodChatMarksState = ReturnType<typeof usePodChatMarks>

export function usePodChatMarks(input: {
  demo: boolean
  hostId: string
  stores?: PodChatMarkStores
}) {
  const { demo, hostId } = input
  const own = useMemo(
    () => (demo ? podDemoChatMarkStores() : podAsyncChatMarkStores(hostId)),
    [demo, hostId]
  )
  const stores = input.stores ?? own
  const hidden = usePodStored<PodChatMarks, PodChatMarkOp>(
    stores.hidden,
    POD_CHAT_MARKS_EMPTY,
    applyPodHiddenChatsOp
  )
  const kept = usePodStored<PodChatMarks, PodChatMarkOp>(
    stores.kept,
    POD_CHAT_MARKS_EMPTY,
    applyPodOpenSubchatsOp
  )
  const { change: changeHidden } = hidden
  const { change: changeKept } = kept
  return useMemo(
    () => ({
      hidden: hidden.value,
      kept: kept.value,
      hide: (botId: string, ids: readonly string[]) => {
        changeHidden({ kind: 'add', botId, ids })
        changeKept({ kind: 'remove', botId, ids })
      },
      unhide: (botId: string, ids: readonly string[]) => {
        changeHidden({ kind: 'remove', botId, ids })
      },
      keep: (botId: string, ids: readonly string[]) => {
        changeKept({ kind: 'add', botId, ids })
      },
      release: (botId: string, ids: readonly string[]) => {
        changeKept({ kind: 'remove', botId, ids })
      },
      /** A chat the host deleted: no mark of it is needed any more. */
      forget: (botId: string, ids: readonly string[]) => {
        changeHidden({ kind: 'remove', botId, ids })
        changeKept({ kind: 'remove', botId, ids })
      }
    }),
    [hidden.value, kept.value, changeHidden, changeKept]
  )
}
