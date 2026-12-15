// The sheets of pinning, grouping and dressing a bot, on the shell's one sheet slot: a bot's quick
// menu, its avatar, its group, the groups themselves, a new section and a group's bots. One sheet
// can hand over to the next (the quick menu to the group picker, the picker to the groups, a new
// section to picking its bots) and focus still goes back to where the first was opened from.
import { listJa } from '../locales/pod-list-ja'
import { StyleSheet, Text } from 'react-native'
import type { PodListFilter } from '../core/pod-bot-list'
import { podGroupOf } from '../core/pod-bot-groups'
import { podListStaged, podStagePin } from '../core/pod-group-view'
import type { PodBot } from '../core/pod-chat-model'
import { PodAvatarSheet } from './PodAvatarSheet'
import { PodBotActionsSheet } from './PodBotActionsSheet'
import { PodGroupManageSheet } from './PodGroupManageSheet'
import { PodGroupStorageNotice } from './PodGroupStorageNotice'
import { PodGroupCreate } from './PodGroupCreate'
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
  /** What the talk list shows now: a bot's pin has a place only where the stage is on screen. */
  filter: PodListFilter
  query: string
  searchOpen: boolean
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onSheet: (sheet: PodOrganizeSheet | null) => void
  onOpenThreads: (botId: string) => void
  onNewThread: (botId: string) => void
  onOpenProfile: (botId: string) => void
  /** Back to the 新規作成 sheet a new section was started from. */
  onBackToNew: () => void
  /** A section made from the ＋ sheet is done with: the list shows it. */
  onSectionMade: (groupId: string) => void
}) {
  const theme = usePodTheme()
  const { sheet, organize, bots } = props
  const close = () => props.onSheet(null)
  const storageNotice = <PodGroupStorageNotice storage={organize} />
  const frame = {
    bottomInset: props.bottomInset,
    topInset: props.topInset,
    origin: props.origin,
    onClose: close
  }
  const bot = 'botId' in sheet ? (bots.find((each) => each.id === sheet.botId) ?? null) : null
  const gone = (
    <PodSheet title={listJa.missing} {...frame} testID="pod-sheet-gone">
      <Text style={{ color: theme.ink3, fontSize: 13, textAlign: 'center', paddingVertical: 24 }}>
        {listJa.noLongerListed}
      </Text>
    </PodSheet>
  )
  if (
    !organize.groupsReady &&
    (sheet.kind === 'group-pick' ||
      sheet.kind === 'groups' ||
      sheet.kind === 'group-create' ||
      sheet.kind === 'group-add')
  ) {
    return (
      <PodSheet
        title={organize.groupsReadFailed ? listJa.section : listJa.loadingSections}
        {...frame}
        onBack={sheet.kind === 'group-create' ? props.onBackToNew : undefined}
      >
        {storageNotice}
      </PodSheet>
    )
  }
  switch (sheet.kind) {
    case 'bot-actions': {
      if (!bot) {
        return gone
      }
      // A place on the stage, and moving along it, only where the stage is on screen.
      const stage = organize.scopedPins
      const pin = podStagePin(stage, bot.id, podListStaged(props))
      return (
        <PodBotActionsSheet
          {...frame}
          bot={bot}
          glyph={organize.glyphOf(bot)}
          pin={pin}
          pinned={organize.pinnedIds.includes(bot.id)}
          pinsReady={organize.pinsReady}
          groupName={podGroupOf(organize.groups, bot.id)?.name ?? null}
          creatingThread={props.creatingThread}
          onTogglePin={() => {
            if (organize.togglePin(bot.id)) {
              close()
            }
          }}
          onMovePin={(delta) => organize.movePin(bot.id, delta, stage)}
          onOpenGroup={() => props.onSheet({ kind: 'group-pick', botId: bot.id })}
          onOpenThreads={() => props.onOpenThreads(bot.id)}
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
          {...organize.lookOf(bot)}
          autoColor={organize.autoColorOf(bot)}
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
          storageNotice={storageNotice}
          onAssign={(groupId) => {
            if (organize.assignGroup(bot.id, groupId)) {
              close()
            }
          }}
          onCreate={(name) => {
            const created = organize.createGroup(name, bot.id) !== null
            if (created) {
              close()
            }
            return created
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
          storageNotice={storageNotice}
          onChange={organize.changeGroup}
          onCreate={(name) => organize.createGroup(name) !== null}
        />
      )
    case 'group-create':
      return (
        <PodSheet
          title={listJa.newSection}
          {...frame}
          onBack={props.onBackToNew}
          testID="pod-sheet-group-create"
        >
          {storageNotice}
          <Text style={[styles.lead, { color: theme.ink3 }]}>{SECTION_LEAD}</Text>
          <PodGroupCreate
            testID="pod-group-create"
            groups={organize.groups}
            onCreate={(name) => {
              const groupId = organize.createGroup(name)
              if (groupId !== null) {
                props.onSheet({ kind: 'group-add', groupId, fresh: true })
              }
              return groupId !== null
            }}
          />
        </PodSheet>
      )
    case 'group-add': {
      const group = organize.groups.groups.find((each) => each.id === sheet.groupId)
      const finish = () => {
        if (sheet.fresh) {
          props.onSectionMade(sheet.groupId)
        }
        close()
      }
      const saved = organize.groupsSaveStatus === 'saved'
      return group ? (
        <PodGroupAddSheet
          {...frame}
          onClose={saved ? finish : close}
          onDone={() => {
            if (saved) {
              finish()
            }
          }}
          saving={!saved}
          storageNotice={storageNotice}
          group={group}
          groups={organize.groups}
          bots={bots}
          pinnedIds={organize.pinnedIds}
          glyphOf={organize.glyphOf}
          onAssign={(botId, groupId) => organize.changeGroup({ kind: 'assign', botId, groupId })}
        />
      ) : (
        gone
      )
    }
  }
}

const SECTION_LEAD =
  'Bot を分けて、一覧に見出しを付けます。名前を入れるか、候補から選んでください。'

const styles = StyleSheet.create({
  lead: { fontSize: 13.5, lineHeight: 20, paddingHorizontal: 10, paddingBottom: 2 }
})
