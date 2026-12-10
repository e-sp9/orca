// The avatars the person picked, per host (the demo host's under a key of its own).
import { useCallback, useMemo } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  applyPodAvatarOp,
  createPodAvatarStore,
  POD_AVATARS_DEMO_STORAGE_KEY,
  podHostAvatarsKey,
  type PodAvatarOp
} from '../core/pod-avatar-store'
import type { PodAvatarChoice, PodAvatarChoices } from '../core/pod-pals'
import type { PodStore } from '../core/pod-stored'
import { usePodStored } from './use-pod-stored'

export type PodAvatarStore = PodStore<PodAvatarChoices>

export function podAsyncAvatarStore(hostId: string): PodAvatarStore {
  return createPodAvatarStore(AsyncStorage, podHostAvatarsKey(hostId))
}

export const podDemoAvatarStore = createPodAvatarStore(AsyncStorage, POD_AVATARS_DEMO_STORAGE_KEY)
const NO_CHOICES: PodAvatarChoices = new Map()

export function usePodAvatars(
  store: PodAvatarStore,
  initial: PodAvatarChoices = NO_CHOICES
): {
  choices: PodAvatarChoices
  /** Sets parts of a bot's avatar; null puts the bot back in its default. */
  setAvatar: (botId: string, choice: PodAvatarChoice | null) => void
} {
  const { value, change } = usePodStored<PodAvatarChoices, PodAvatarOp>(
    store,
    initial,
    applyPodAvatarOp
  )
  const setAvatar = useCallback(
    (botId: string, choice: PodAvatarChoice | null) => change({ botId, choice }),
    [change]
  )
  return useMemo(() => ({ choices: value, setAvatar }), [value, setAvatar])
}
