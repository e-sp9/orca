// The shell's sheets in one layer: the ＋ sheets (新規作成 and every bot to pick from), the organize
// sheets (a bot's menu, avatar, sections) or the chat sheets (a bot's chats, the host, the
// viewers), and over any of them the tidy-up sheet a long press on a chat opened, so closing it
// goes back to the sheet it was opened from.
import { PodToast, type PodToastAction } from './PodToast'
import { PodNeedsElsewhereSheet } from './PodNeedsElsewhereSheet'
import type { PodElsewhereData } from './use-pod-needs-elsewhere'
import type { PodNotifyControls } from './use-pod-alerts'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodHostLink, PodThread } from '../core/pod-chat-model'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import type { PodListFilter } from '../core/pod-bot-list'
import type { PodThreadShelf } from '../core/pod-thread-shelves'
import { PodChatSheets, type PodChatSheet, type PodUsageSheetData } from './PodChatSheets'
import { PodNewChatPickSheet } from './PodNewChatPickSheet'
import { PodNewSheet, type PodNewBots } from './PodNewSheet'
import { PodOrganizeSheets } from './PodOrganizeSheets'
import type { PodFocusTarget } from './PodOverlay'
import type { PodThreadHistoryData } from './PodThreadHistory'
import { isPodNewSheet } from './pod-new-sheet'
import { isPodOrganizeSheet } from './pod-organize-sheet'
import type { PodThemeMode } from './pod-theme'
import { PodChatTidySheet, type PodChatTidy } from './use-pod-chat-tidy'
import type { usePodOrganize } from './use-pod-organize'

export function PodChatShellSheets(props: {
  notifications?: PodNotifyControls
  sheet: PodChatSheet | null
  organize: ReturnType<typeof usePodOrganize>
  tidy: PodChatTidy
  facade: PodChatFacade
  host: PodHostLink
  /** The open bot. */
  bot: PodBot | null
  /** The open bot's chats as the shell read them, and the chat shown (null when none is). */
  toast: string | null
  toastAction: PodToastAction | null
  elsewhere: PodElsewhereData
  onElsewhere: (botId: string) => void
  history: Omit<PodThreadHistoryData, 'counts' | 'countsReady' | 'rows'>
  threadCounts: Pick<PodThreadHistoryData, 'counts' | 'countsReady' | 'rows'>
  visibleChatId: string | null
  now: number
  creatingThread: boolean
  filter: PodListFilter
  query: string
  searchOpen: boolean
  mode: PodThemeMode
  followingSystem: boolean
  insets: { top: number; bottom: number }
  origin: PodFocusTarget
  /** The bots the ＋ sheets start a new chat with, and how their read went. */
  newBots: PodNewBots
  onSheet: (sheet: PodChatSheet | null) => void
  onNewThread: (botId: string) => void
  onSectionMade: (groupId: string) => void
  onOpenThreads: (botId: string, origin?: PodFocusTarget) => void
  onOpenProfile: (botId: string) => void
  onPickThread: (botId: string, thread: PodThread, shelf: PodThreadShelf) => void
  onTheme: (choice: PodThemeChoice) => void
  onRefresh: () => void
  onRepair: () => void
  /** The host's AI usage, for its sheet. */
  usage: { sheet: PodUsageSheetData | null }
}) {
  const { sheet, tidy, history, visibleChatId, threadCounts } = props
  const insets = { topInset: props.insets.top, bottomInset: props.insets.bottom }
  const sheetBot =
    sheet?.kind === 'threads'
      ? (tidy.countedBots.find((each) => each.id === sheet.botId) ?? null)
      : props.bot
  const open = sheetBot !== null && sheetBot.id === props.bot?.id
  return (
    <>
      {sheet === null ? null : sheet.kind === 'needs-elsewhere' ? (
        props.bot && sheet.botId === props.bot.id ? (
          <PodNeedsElsewhereSheet
            key={JSON.stringify([sheet.botId, sheet.itemUid])}
            {...insets}
            origin={props.origin}
            itemUid={sheet.itemUid}
            bot={props.bot}
            facade={props.facade}
            onSheet={props.onSheet}
            data={props.elsewhere}
            footer={
              props.toast ? (
                <PodToast docked message={props.toast} action={props.toastAction} bottom={0} />
              ) : null
            }
            onPickThread={props.onPickThread}
          />
        ) : null
      ) : isPodNewSheet(sheet) ? (
        sheet.kind === 'new' ? (
          <PodNewSheet
            {...insets}
            origin={props.origin}
            onClose={() => props.onSheet(null)}
            data={props.newBots}
            groups={props.organize.groups}
            groupStorage={props.organize}
            onPickAll={() => props.onSheet({ kind: 'new-chat-pick' })}
            onCreateSection={() => props.onSheet({ kind: 'group-create' })}
            onManageSections={() => props.onSheet({ kind: 'groups' })}
          />
        ) : (
          <PodNewChatPickSheet
            {...insets}
            origin={props.origin}
            onClose={() => props.onSheet(null)}
            onBack={() => props.onSheet({ kind: 'new' })}
            data={props.newBots}
            now={props.now}
          />
        )
      ) : isPodOrganizeSheet(sheet) ? (
        <PodOrganizeSheets
          {...{ sheet, ...insets }}
          organize={props.organize}
          bots={tidy.countedBots}
          creatingThread={props.creatingThread}
          filter={props.filter}
          query={props.query}
          searchOpen={props.searchOpen}
          origin={props.origin}
          onSheet={props.onSheet}
          onNewThread={props.onNewThread}
          onOpenThreads={props.onOpenThreads}
          onOpenProfile={props.onOpenProfile}
          onBackToNew={() => props.onSheet({ kind: 'new' })}
          onSectionMade={props.onSectionMade}
        />
      ) : (
        <PodChatSheets
          onElsewhere={props.onElsewhere}
          onBackNeeds={props.onSheet}
          notifications={props.notifications}
          onRetryVisual={() => {
            if (sheet.kind === 'visual') {
              props.onSheet({ ...sheet, request: sheet.request + 1, read: null })
            }
          }}
          {...{ sheet, ...insets }}
          facade={props.facade}
          host={props.host}
          now={props.now}
          creatingThread={props.creatingThread}
          bot={sheetBot}
          sharedThreads={
            open
              ? {
                  ...history,
                  rows: threadCounts.rows,
                  counts: threadCounts.counts,
                  countsReady: threadCounts.countsReady
                }
              : undefined
          }
          readThreads={tidy.readThreads}
          chatId={open ? visibleChatId : null}
          marks={tidy.marksOf(sheetBot?.id ?? null)}
          changes={tidy.changesOf(sheetBot?.id ?? null)}
          mode={props.mode}
          followingSystem={props.followingSystem}
          origin={props.origin}
          onClose={() => props.onSheet(null)}
          onPickThread={(picked, shelf) =>
            sheetBot && props.onPickThread(sheetBot.id, picked, shelf)
          }
          onNewThread={() => sheetBot && props.onNewThread(sheetBot.id)}
          onThreadActions={(picked, _shelf, origin, counts) =>
            sheetBot && tidy.open(sheetBot.id, picked, origin, counts)
          }
          onHideMany={(threads) => sheetBot && tidy.tools.hideMany(sheetBot.id, threads)}
          onTheme={props.onTheme}
          onRefresh={props.onRefresh}
          onRepair={props.onRepair}
          usage={props.usage.sheet}
        />
      )}
      <PodChatTidySheet
        {...{ tidy, ...insets }}
        now={props.now}
        creatingThread={props.creatingThread}
        onNewThread={props.onNewThread}
        onOpenHistory={props.onOpenThreads}
      />
    </>
  )
}
