/** The sheets of pinning, grouping and dressing a bot (PodOrganizeSheets draws them). */
export type PodOrganizeSheet =
  /** A bot's quick menu, from a long press on the talk list. */
  | { kind: 'bot-actions'; botId: string }
  | { kind: 'avatar'; botId: string }
  | { kind: 'group-pick'; botId: string }
  | { kind: 'groups' }
  /** Picking the bots of a group. */
  | { kind: 'group-add'; groupId: string }

const KINDS: readonly string[] = ['bot-actions', 'avatar', 'group-pick', 'groups', 'group-add']

export function isPodOrganizeSheet<T extends { kind: string }>(
  sheet: T | PodOrganizeSheet
): sheet is PodOrganizeSheet {
  return KINDS.includes(sheet.kind)
}
