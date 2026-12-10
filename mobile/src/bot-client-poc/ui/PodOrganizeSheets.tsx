// The sheets of pinning, grouping and dressing a bot, on the shell's one sheet slot: a bot's quick
// menu, its avatar, its group, the groups themselves and a group's bots. One sheet can hand over
// to the next (the quick menu to the group picker, the picker to the groups) and focus still goes
// back to where the first was opened from.
import { Text } from 'react-native'
import { podGroupOf } from '../core/pod-bot-groups'
import type { PodBot } from '../core/pod-chat-model'
import { PodAvatarSheet } from './PodAvatarSheet'
import { PodBotActionsSheet } from './PodBotActionsSheet'
import { PodGroupManageSheet } from './PodGroupManageSheet'
import { PodGroupAddSheet, PodGroupPickSheet } from './PodGroupSheets'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet } from './PodSheet'
import type { PodOrganizeSheet } from './pod-organize-sheet'
import { usePodTheme } from './pod-theme'
import type { PodOrganize } from './use-pod-organize'

export function PodOrganizeSheets(props: {
  sheet: PodOrganizeSheet
  organize: PodOrganize
  bots: readonly PodBot[]
  creatingThread: boolean
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onSheet: (sheet: PodOrganizeSheet | null) => void
  onNewThread: (botId: string) => void
  onOpenProfile: (botId: string) => void
}) {
  const theme = usePodTheme()
  const { sheet, organize, bots } = props
  const close = () => props.onSheet(null)
  const frame = {
    bottomInset: props.bottomInset,
    topInset: props.topInset,
    origin: props.origin,
    onClose: close
  }
  const bot = 'botId' in sheet ? (bots.find((each) => each.id === sheet.botId) ?? null) : null
  const gone = (
    <PodSheet title="見つかりません" {...frame} testID="pod-sheet-gone">
      <Text style={{ color: theme.ink3, fontSize: 13, textAlign: 'center', paddingVertical: 24 }}>
        一覧が更新され、この項目はなくなりました
      </Text>
    </PodSheet>
  )
  switch (sheet.kind) {
    case 'bot-actions': {
      if (!bot) {
        return gone
      }
      const index = organize.pinned.findIndex((each) => each.id === bot.id)
      return (
        <PodBotActionsSheet
          {...frame}
          bot={bot}
          glyph={organize.glyphOf(bot)}
          pin={index === -1 ? null : { index, count: organize.pinned.length }}
          groupName={podGroupOf(organize.groups, bot.id)?.name ?? null}
          creatingThread={props.creatingThread}
          onTogglePin={() => {
            organize.togglePin(bot.id)
            close()
          }}
          onMovePin={(delta) => organize.movePin(bot.id, delta)}
          onOpenGroup={() => props.onSheet({ kind: 'group-pick', botId: bot.id })}
          onNewThread={() => props.onNewThread(bot.id)}
          onOpenProfile={() => props.onOpenProfile(bot.id)}
        />
      )
    }
    case 'avatar':
      return bot ? (
        <PodAvatarSheet
          {...frame}
          bot={bot}
          glyph={organize.glyphOf(bot)}
          customized={organize.choices.has(bot.id)}
          onChoose={(choice) => organize.setAvatar(bot.id, choice)}
          onReset={() => organize.setAvatar(bot.id, null)}
        />
      ) : (
        gone
      )
    case 'group-pick':
      return bot ? (
        <PodGroupPickSheet
          {...frame}
          bot={bot}
          groups={organize.groups}
          onAssign={(groupId) => {
            organize.assignGroup(bot.id, groupId)
            close()
          }}
          onCreate={(name) => {
            organize.createGroup(name, bot.id)
            close()
          }}
          onManage={() => props.onSheet({ kind: 'groups' })}
        />
      ) : (
        gone
      )
    case 'groups':
      return (
        <PodGroupManageSheet
          {...frame}
          groups={organize.groups}
          bots={bots}
          onChange={organize.changeGroup}
          onCreate={(name) => organize.createGroup(name)}
        />
      )
    case 'group-add': {
      const group = organize.groups.groups.find((each) => each.id === sheet.groupId)
      return group ? (
        <PodGroupAddSheet
          {...frame}
          group={group}
          groups={organize.groups}
          bots={bots}
          glyphOf={organize.glyphOf}
          onAssign={(botId, groupId) => organize.changeGroup({ kind: 'assign', botId, groupId })}
        />
      ) : (
        gone
      )
    }
  }
}
