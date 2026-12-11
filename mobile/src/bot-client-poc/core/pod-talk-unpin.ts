// Where a pin dropped on the list will show up as a row once its pin is gone: which section, and
// before which row. The list opens a gap there while the drop lands, so the row takes its place
// without pushing the rows under it down in one jump.
import { applyPodGroupOp } from './pod-bot-groups'
import { podTalkListView } from './pod-group-view'
import type { PodTalkDrop } from './pod-talk-dnd'

export function podUnpinPlace(
  input: Parameters<typeof podTalkListView>[0],
  drop: PodTalkDrop
): { sectionId: string; beforeId: string | null } | null {
  if (drop.kind !== 'unpin') {
    return null
  }
  const groups =
    drop.groupId === undefined
      ? input.groups
      : applyPodGroupOp(input.groups, { kind: 'assign', botId: drop.botId, groupId: drop.groupId })
  const now = podTalkListView(input)
  const then = podTalkListView({
    ...input,
    groups,
    pinned: input.pinned.filter((bot) => bot.id !== drop.botId)
  })
  for (const section of then.sections) {
    const index = section.bots.findIndex((bot) => bot.id === drop.botId)
    if (index === -1) {
      continue
    }
    // A section that isn't on screen yet, or is folded, has no gap to open.
    const shown = now.sections.find((each) => each.id === section.id)
    return shown && !shown.collapsed
      ? { sectionId: section.id, beforeId: section.bots[index + 1]?.id ?? null }
      : null
  }
  return null
}
