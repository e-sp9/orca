// The person's bot groups, per host (the demo host's under a key of its own).
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  applyPodGroupOp,
  POD_GROUPS_EMPTY,
  type PodBotGroups,
  type PodGroupOp
} from '../core/pod-bot-groups'
import {
  createPodGroupStore,
  POD_GROUPS_DEMO_STORAGE_KEY,
  podHostGroupsKey
} from '../core/pod-group-store'
import type { PodStore } from '../core/pod-stored'
import { usePodStored, type PodStoredChange } from './use-pod-stored'

export type PodGroupStore = PodStore<PodBotGroups>

export function podAsyncGroupStore(hostId: string): PodGroupStore {
  return createPodGroupStore(AsyncStorage, podHostGroupsKey(hostId))
}

export const podDemoGroupStore = createPodGroupStore(AsyncStorage, POD_GROUPS_DEMO_STORAGE_KEY)

export function usePodGroups(store: PodGroupStore, initial: PodBotGroups = POD_GROUPS_EMPTY) {
  const { value, status, saveStatus, change, reload, retrySave, whenSaved } = usePodStored<
    PodBotGroups,
    PodGroupOp
  >(store, initial, applyPodGroupOp)
  return {
    groups: value,
    groupsReady: status === 'loaded',
    groupsReadFailed: status === 'failed',
    groupsSaveStatus: saveStatus,
    reloadGroups: reload,
    retryGroupsSave: retrySave,
    whenGroupsSaved: whenSaved,
    changeGroups: (next: PodStoredChange<PodBotGroups, PodGroupOp>) => change(next, 'loaded')
  }
}
