// What the talk list shows once pins and groups are applied, kept pure so it is tested without a
// renderer: the pinned stage (only pinned bots), the list under it (only unpinned ones, so no bot
// is in both), the group pills across the top and the list's sections with their folds.
import { podListedBots, podNeedsYouTotal, type PodListFilter } from './pod-bot-list'
import { POD_GROUP_OTHER, POD_GROUP_OTHER_NAME, type PodBotGroups } from './pod-bot-groups'
import type { PodBot } from './pod-chat-model'
import { podBotBusy } from './pod-workers'

/** What a pill or a folded section says about the bots inside it. */
export type PodGroupMark = 'needs-you' | 'working' | null

export type PodGroupPill = { id: string; name: string; count: number; mark: PodGroupMark }

export type PodListSection = {
  id: string
  /** Null for a plain list with no heading. */
  name: string | null
  /** Every bot of the section; a folded section still counts them. */
  bots: PodBot[]
  collapsed: boolean
  mark: PodGroupMark
}

export type PodTalkListView = {
  /** The pinned stage; empty hides it. */
  stage: PodBot[]
  sections: PodListSection[]
  /** How many bots the list holds, folded ones included. */
  listed: number
  needsTotal: number
  /** The group picked in the pills, or null for "すべて" (also when the picked group is gone). */
  groupId: string | null
  /** The picked group has no bot at all: the list offers to add some. */
  emptyGroup: boolean
}

function markOf(
  bots: readonly Pick<PodBot, 'needsYou' | 'working' | 'runningWorkerCount'>[]
): PodGroupMark {
  if (bots.some((bot) => bot.needsYou > 0)) {
    return 'needs-you'
  }
  return bots.some(podBotBusy) ? 'working' : null
}

/** One pill per group, in the person's order, counting pinned bots too. */
export function podGroupPills(bots: readonly PodBot[], groups: PodBotGroups): PodGroupPill[] {
  return groups.groups.map((group) => {
    const members = bots.filter((bot) => groups.memberOf.get(bot.id) === group.id)
    return { id: group.id, name: group.name, count: members.length, mark: markOf(members) }
  })
}

/**
 * The list under the stage as sections: one per group that has an unpinned bot, in the person's
 * order, then "その他" for the bots in no group. With no groups, the list is plain.
 */
export function podGroupSections(
  listed: readonly PodBot[],
  groups: PodBotGroups
): PodListSection[] {
  if (groups.groups.length === 0) {
    return [plain(listed)]
  }
  const sections: PodListSection[] = []
  const grouped = new Set<string>()
  for (const group of groups.groups) {
    const bots = listed.filter((bot) => groups.memberOf.get(bot.id) === group.id)
    if (bots.length === 0) {
      continue
    }
    for (const bot of bots) {
      grouped.add(bot.id)
    }
    sections.push({
      id: group.id,
      name: group.name,
      bots,
      collapsed: groups.collapsed.includes(group.id),
      mark: markOf(bots)
    })
  }
  const others = listed.filter((bot) => !grouped.has(bot.id))
  if (others.length > 0) {
    sections.push({
      id: POD_GROUP_OTHER,
      name: POD_GROUP_OTHER_NAME,
      bots: others,
      collapsed: groups.collapsed.includes(POD_GROUP_OTHER),
      mark: markOf(others)
    })
  }
  return sections
}

function plain(bots: readonly PodBot[]): PodListSection {
  return { id: 'all', name: null, bots: [...bots], collapsed: false, mark: null }
}

/**
 * The pinned stage is on screen only on the plain list: search, "要確認" and "実行中" list every
 * match in one place, with no stage above.
 */
export function podListStaged(input: {
  filter: PodListFilter
  query: string
  searchOpen: boolean
}): boolean {
  return !input.searchOpen && input.filter === 'all' && input.query.trim().length === 0
}

/**
 * A bot's place among the pins on the stage and how many are on it; null when the bot is not on
 * it, or when no stage is on screen (so a quick menu offers no move that nothing would show).
 */
export function podStagePin(
  stage: readonly Pick<PodBot, 'id'>[],
  botId: string,
  staged: boolean
): { index: number; count: number } | null {
  const index = staged ? stage.findIndex((bot) => bot.id === botId) : -1
  return index === -1 ? null : { index, count: stage.length }
}

export function podTalkListView(input: {
  bots: readonly PodBot[]
  /** The person's pins, in their order (podPinnedBots). */
  pinned: readonly PodBot[]
  groups: PodBotGroups
  /** The pill picked, or null for "すべて". */
  groupId: string | null
  filter: PodListFilter
  query: string
  /** The search screen: every bot in one plain list, whatever group is picked. */
  searchOpen: boolean
}): PodTalkListView {
  const groupId =
    !input.searchOpen && input.groups.groups.some((group) => group.id === input.groupId)
      ? input.groupId
      : null
  const inScope = (bot: PodBot) => groupId === null || input.groups.memberOf.get(bot.id) === groupId
  const scoped = input.bots.filter(inScope)
  const staged = podListStaged(input)
  const stage = staged ? input.pinned.filter(inScope) : []
  const listed = podListedBots(scoped, {
    filter: input.filter,
    query: input.query,
    pinned: input.pinned,
    flat: input.searchOpen
  })
  const sections =
    staged && groupId === null ? podGroupSections(listed, input.groups) : [plain(listed)]
  return {
    stage,
    sections,
    listed: listed.length,
    needsTotal: podNeedsYouTotal(scoped),
    groupId,
    emptyGroup: groupId !== null && scoped.length === 0
  }
}

export function podPillRevealOffset(
  pill: { x: number; width: number },
  viewport: { x: number; width: number },
  offset: number,
  max: number
): number {
  const left = pill.x - viewport.x
  const right = left + pill.width - viewport.width
  const shift = left < 0 ? left : Math.max(0, right)
  return Math.min(max, Math.max(0, offset + shift))
}
