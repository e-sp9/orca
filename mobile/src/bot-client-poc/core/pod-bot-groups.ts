// Bot groups: the person's own way to sort bots ("仕事", "個人開発"). A bot is in one group or in
// none; groups have an order; a section of the list can be folded. Every change is a small
// operation applied by a pure function, so a change made before the saved groups were read is
// replayed on top of them instead of replacing them.
export type PodBotGroup = { id: string; name: string }

export type PodBotGroups = {
  /** In the order the person arranged them. */
  readonly groups: readonly PodBotGroup[]
  /** Bot id → group id. A bot the host no longer lists keeps its entry, in case it comes back. */
  readonly memberOf: ReadonlyMap<string, string>
  /** The folded sections of the list: group ids, and POD_GROUP_OTHER for the bots in no group. */
  readonly collapsed: readonly string[]
}

export const POD_GROUPS_EMPTY: PodBotGroups = { groups: [], memberOf: new Map(), collapsed: [] }
/** The section of the bots that are in no group. */
export const POD_GROUP_OTHER = '~other'
export const POD_GROUP_OTHER_NAME = 'その他'
export const POD_GROUP_MAX = 12
export const POD_GROUP_NAME_MAX = 20
/** Far more bots than a host lists. */
export const POD_GROUP_MEMBERS_MAX = 1000
/** One tap makes one of these (those not made yet are offered). */
export const POD_GROUP_PRESETS: readonly string[] = [
  'メイン',
  '仕事',
  '個人開発',
  'お金・経理',
  '発信・メモ'
]

export type PodGroupOp =
  /** `id` is made by the caller, so replaying the operation makes the same group. */
  | { kind: 'create'; id: string; name: string; botId?: string }
  | { kind: 'rename'; groupId: string; name: string }
  | { kind: 'move'; groupId: string; delta: -1 | 1 }
  /** Puts a group at `index` in the order (a drag): the groups between slide over by one. */
  | { kind: 'place'; groupId: string; index: number }
  | { kind: 'remove'; groupId: string }
  | { kind: 'assign'; botId: string; groupId: string | null }
  | { kind: 'collapse'; sectionId: string; collapsed: boolean }

const groupNameSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null

export function podGroupInputName(value: string): string {
  const characters = groupNameSegmenter
    ? Array.from(groupNameSegmenter.segment(value), ({ segment }) => segment)
    : Array.from(value)
  return characters.slice(0, POD_GROUP_NAME_MAX).join('')
}

/** A name as it is kept: one line, single spaces, at most POD_GROUP_NAME_MAX characters. */
export function podGroupName(value: string): string {
  return podGroupInputName(value.replace(/\s+/g, ' ').trim())
}

function nameKey(value: string): string {
  return podGroupName(value).normalize('NFKC').toLowerCase()
}

export type PodGroupNameProblem = 'empty' | 'duplicate' | 'full'

/** Why `name` can't be a (new, or `exceptId`'s) group name; null when it can. */
export function podGroupNameProblem(
  state: PodBotGroups,
  name: string,
  exceptId: string | null = null
): PodGroupNameProblem | null {
  const key = nameKey(name)
  if (key.length === 0) {
    return 'empty'
  }
  if (state.groups.some((group) => group.id !== exceptId && nameKey(group.name) === key)) {
    return 'duplicate'
  }
  return exceptId === null && state.groups.length >= POD_GROUP_MAX ? 'full' : null
}

export function podGroupNameProblemText(problem: PodGroupNameProblem): string {
  switch (problem) {
    case 'empty':
      return 'セクション名を入力してください'
    case 'duplicate':
      return '同じ名前のセクションがあります'
    case 'full':
      return `セクションは ${POD_GROUP_MAX} 個まで作れます`
  }
}

/** The presets not made yet. */
export function podGroupPresetsLeft(state: PodBotGroups): string[] {
  return POD_GROUP_PRESETS.filter((name) => podGroupNameProblem(state, name) === null)
}

let made = 0

/** A new group's id: unique on this phone, and never the "no group" section's. */
export function podNewGroupId(now: number = Date.now()): string {
  made += 1
  const suffix = Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')
  return `g${now.toString(36)}${made.toString(36)}${suffix}`
}

export function podGroupOf(state: PodBotGroups, botId: string): PodBotGroup | null {
  const groupId = state.memberOf.get(botId)
  return state.groups.find((group) => group.id === groupId) ?? null
}

function assign(state: PodBotGroups, botId: string, groupId: string | null): PodBotGroups {
  if (botId.length === 0) {
    return state
  }
  const memberOf = new Map(state.memberOf)
  // Set last, so the newest assignments are the ones kept under the cap.
  memberOf.delete(botId)
  if (groupId !== null) {
    if (!state.groups.some((group) => group.id === groupId)) {
      return state
    }
    memberOf.set(botId, groupId)
  }
  return { ...state, memberOf: new Map([...memberOf].slice(-POD_GROUP_MEMBERS_MAX)) }
}

/** Applies one operation; one that can't apply (a taken name, a group gone) changes nothing. */
export function applyPodGroupOp(state: PodBotGroups, op: PodGroupOp): PodBotGroups {
  switch (op.kind) {
    case 'create': {
      if (
        op.id.length === 0 ||
        op.id === POD_GROUP_OTHER ||
        state.groups.some((group) => group.id === op.id) ||
        podGroupNameProblem(state, op.name) !== null
      ) {
        return state
      }
      const created = {
        ...state,
        groups: [...state.groups, { id: op.id, name: podGroupName(op.name) }]
      }
      return op.botId === undefined ? created : assign(created, op.botId, op.id)
    }
    case 'rename': {
      if (podGroupNameProblem(state, op.name, op.groupId) !== null) {
        return state
      }
      return {
        ...state,
        groups: state.groups.map((group) =>
          group.id === op.groupId ? { ...group, name: podGroupName(op.name) } : group
        )
      }
    }
    case 'move': {
      const from = state.groups.findIndex((group) => group.id === op.groupId)
      const moved = state.groups[from]
      const other = state.groups[from + op.delta]
      if (!moved || !other) {
        return state
      }
      const groups = [...state.groups]
      groups[from] = other
      groups[from + op.delta] = moved
      return { ...state, groups }
    }
    case 'place': {
      const from = state.groups.findIndex((group) => group.id === op.groupId)
      const moved = state.groups[from]
      if (!moved || !Number.isFinite(op.index)) {
        return state
      }
      const to = Math.max(0, Math.min(Math.trunc(op.index), state.groups.length - 1))
      if (to === from) {
        return state
      }
      const groups = state.groups.filter((group) => group.id !== op.groupId)
      groups.splice(to, 0, moved)
      return { ...state, groups }
    }
    case 'remove': {
      if (!state.groups.some((group) => group.id === op.groupId)) {
        return state
      }
      // The group's bots go back to no group; nothing else about them changes.
      return {
        groups: state.groups.filter((group) => group.id !== op.groupId),
        memberOf: new Map([...state.memberOf].filter(([, groupId]) => groupId !== op.groupId)),
        collapsed: state.collapsed.filter((id) => id !== op.groupId)
      }
    }
    case 'assign':
      return assign(state, op.botId, op.groupId)
    case 'collapse': {
      const known =
        op.sectionId === POD_GROUP_OTHER || state.groups.some((group) => group.id === op.sectionId)
      const without = state.collapsed.filter((id) => id !== op.sectionId)
      if (!known || state.collapsed.includes(op.sectionId) === op.collapsed) {
        return state
      }
      return { ...state, collapsed: op.collapsed ? [...without, op.sectionId] : without }
    }
  }
}
