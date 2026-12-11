// Groups survive restarts, per host. Whatever storage hands back is sanitized: bad JSON or a
// foreign shape reads as "no groups saved"; a group with no usable name, a second group of the
// same id or name, a membership of a group that isn't there and a fold of a section that isn't
// there are each dropped on their own.
import {
  POD_GROUP_MAX,
  POD_GROUP_MEMBERS_MAX,
  POD_GROUP_OTHER,
  podGroupName,
  podGroupNameProblem,
  type PodBotGroup,
  type PodBotGroups
} from './pod-bot-groups'
import { createPodJsonStore, type PodKeyValueStorage, type PodStore } from './pod-stored'

export const POD_GROUPS_STORAGE_KEY = 'podchat.botGroups.v1'
/** The demo host's groups, kept apart so a demo never regroups the paired desktop's bots. */
export const POD_GROUPS_DEMO_STORAGE_KEY = 'podchat.demo.botGroups.v1'

export function podHostGroupsKey(hostId: string): string {
  return `${POD_GROUPS_STORAGE_KEY}.${encodeURIComponent(hostId)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The saved groups, or null when nothing (readable) was saved. */
export function parsePodBotGroups(raw: string | null): PodBotGroups | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || !Array.isArray(value.groups)) {
      return null
    }
    const groups: PodBotGroup[] = []
    // The groups read so far, for the name check: a second group of one name is dropped.
    const read: PodBotGroups = { groups, memberOf: new Map(), collapsed: [] }
    for (const saved of value.groups) {
      if (
        groups.length < POD_GROUP_MAX &&
        isRecord(saved) &&
        typeof saved.id === 'string' &&
        saved.id.length > 0 &&
        saved.id !== POD_GROUP_OTHER &&
        typeof saved.name === 'string' &&
        !groups.some((group) => group.id === saved.id) &&
        podGroupNameProblem(read, saved.name) === null
      ) {
        groups.push({ id: saved.id, name: podGroupName(saved.name) })
      }
    }
    const ids = new Set(groups.map((group) => group.id))
    const memberOf = new Map<string, string>()
    if (isRecord(value.memberOf)) {
      for (const [botId, groupId] of Object.entries(value.memberOf)) {
        if (botId.length > 0 && typeof groupId === 'string' && ids.has(groupId)) {
          memberOf.set(botId, groupId)
        }
      }
    }
    const collapsed = Array.isArray(value.collapsed)
      ? value.collapsed.filter(
          (id): id is string => typeof id === 'string' && (id === POD_GROUP_OTHER || ids.has(id))
        )
      : []
    return {
      groups,
      memberOf: new Map([...memberOf].slice(-POD_GROUP_MEMBERS_MAX)),
      collapsed: [...new Set(collapsed)]
    }
  } catch {
    return null
  }
}

export function serializePodBotGroups(state: PodBotGroups): string {
  return JSON.stringify({
    groups: state.groups,
    memberOf: Object.fromEntries(state.memberOf),
    collapsed: state.collapsed
  })
}

export function createPodGroupStore(
  storage: PodKeyValueStorage,
  key: string = POD_GROUPS_STORAGE_KEY
): PodStore<PodBotGroups> {
  return createPodJsonStore<PodBotGroups>(
    storage,
    key,
    {
      parse: parsePodBotGroups,
      serialize: serializePodBotGroups
    },
    { reportWriteFailure: true }
  )
}
