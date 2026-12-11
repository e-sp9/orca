// The shell's sheets in one layer: the organize sheets (a bot's menu, avatar, groups) or the chat
// sheets (a bot's chats, the host, the viewers), and over either the tidy-up sheet a long press on a
// chat opened, so closing it goes back to the sheet it was opened from.
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodHostLink, PodThread } from '../core/pod-chat-model'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import type { PodListFilter } from '../core/pod-bot-list'
import type { PodThreadShelf } from '../core/pod-thread-shelves'
import { PodChatSheets, type PodChatSheet } from './PodChatSheets'
import { PodOrganizeSheets } from './PodOrganizeSheets'
import type { PodFocusTarget } from './PodOverlay'
import type { PodThreadHistoryData } from './PodThreadHistory'
import { isPodOrganizeSheet } from './pod-organize-sheet'
import type { PodThemeMode } from './pod-theme'
import { PodChatTidySheet, type PodChatTidy } from './use-pod-chat-tidy'
import type { usePodOrganize } from './use-pod-organize'

export function PodChatShellSheets(props: {
  sheet: PodChatSheet | null
  organize: ReturnType<typeof usePodOrganize>
  tidy: PodChatTidy
  facade: PodChatFacade
  host: PodHostLink
  /** The open bot. */
  bot: PodBot | null
  /** The open bot's chats as the shell read them, and the chat shown (null when none is). */
  history: Omit<PodThreadHistoryData, 'counts' | 'countsReady'>
  threadCounts: Pick<PodThreadHistoryData, 'counts' | 'countsReady'>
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
  onSheet: (sheet: PodChatSheet | null) => void
  onNewThread: (botId?: string) => void
  onOpenThreads: (botId: string, origin?: PodFocusTarget) => void
  onOpenProfile: (botId: string) => void
  onPickThread: (botId: string, thread: PodThread, shelf: PodThreadShelf) => void
  onTheme: (choice: PodThemeChoice) => void
  onRefresh: () => void
  onRepair: () => void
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
      {sheet === null ? null : isPodOrganizeSheet(sheet) ? (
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
        />
      ) : (
        <PodChatSheets
          {...{ sheet, ...insets }}
          facade={props.facade}
          host={props.host}
          now={props.now}
          creatingThread={props.creatingThread}
          bot={sheetBot}
          sharedThreads={
            open
              ? { ...history, counts: threadCounts.counts, countsReady: threadCounts.countsReady }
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
          onNewThread={() => props.onNewThread(sheetBot?.id)}
          onThreadActions={(picked, _shelf, origin) =>
            sheetBot && tidy.open(sheetBot.id, picked, origin)
          }
          onHideMany={(threads) => sheetBot && tidy.tools.hideMany(sheetBot.id, threads)}
          onTheme={props.onTheme}
          onRefresh={props.onRefresh}
          onRepair={props.onRepair}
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
