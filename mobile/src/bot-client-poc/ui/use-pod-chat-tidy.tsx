// The open bot's chats sorted onto shelves with this phone's marks, the counts every screen takes
// from them (the list's badge, the quick bar, the profile), and the tidy-up sheet a long press on any
// chat opens: close its tab, hide it here, or delete it on the host.
import { useMemo, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread, PodThreadDeletion } from '../core/pod-chat-model'
import { podBotThreadMarks } from '../core/pod-chat-marks'
import {
  podBotOpenCount,
  podThreadIsTerminalRun,
  podThreadShelf,
  podThreadShelves,
  type PodThreadShelf
} from '../core/pod-thread-shelves'
import { podThreadNeeds, type PodThreadCounts } from '../core/pod-thread-switch'
import { podBotWorkersOf } from '../core/pod-workers'
import type { PodFocusTarget } from './PodOverlay'
import { PodThreadActionSheet, type PodThreadActionTarget } from './PodThreadActionSheet'
import type { PodShowToast } from './PodToast'
import type { PodBotsRead } from './use-pod-bots'
import { usePodChatMarks } from './use-pod-chat-marks'
import type { usePodChatThreads } from './use-pod-chat-threads'
import { usePodThreadActions } from './use-pod-thread-actions'

export type PodChatTidy = ReturnType<typeof usePodChatTidy>

export function usePodChatTidy(input: {
  facade: PodChatFacade
  hostId: string
  botList: Pick<PodBotsRead, 'bots' | 'reload' | 'forgetThread'>
  selectedBotId: string | null
  threads: ReturnType<typeof usePodChatThreads>
  /** The open bot's Needs you per chat: a chat waiting on the person is open. */
  counts: PodThreadCounts
  deleteAvailability?: PodThreadDeletion
  showToast: PodShowToast
  closeMenu: () => void
}) {
  const { facade, botList, selectedBotId, threads, counts } = input
  const { bots } = botList
  const { history } = threads
  const marks = usePodChatMarks({ demo: facade.source === 'mock', hostId: input.hostId })
  const [shown, setShown] = useState<{
    target: PodThreadActionTarget
    origin: PodFocusTarget
  } | null>(null)
  const marksOf = (botId: string | null) =>
    podBotThreadMarks(
      marks.hidden,
      marks.kept,
      botId,
      botId === selectedBotId ? threads.pendingIds : []
    )
  const shelves = podThreadShelves(history.threads, counts, marksOf(selectedBotId))
  const threadsRead = history.loaded && !history.failed
  const openCount = shelves.open.length
  // The open bot's chats are read more often than the list's (each notice about it, the fallback):
  // its line on the list takes their replies and workers as soon as they are read.
  const selectedThreads = history.threads
  const countedBots = useMemo(
    () =>
      bots.map((each): PodBot => {
        if (each.id === selectedBotId && threadsRead) {
          return {
            ...each,
            chatCount: openCount,
            working: selectedThreads.some((thread) => thread.live === 'replying'),
            ...podBotWorkersOf(selectedThreads)
          }
        }
        const botMarks = podBotThreadMarks(marks.hidden, marks.kept, each.id)
        return each.chatIds ? { ...each, chatCount: podBotOpenCount(each.chatIds, botMarks) } : each
      }),
    [bots, selectedBotId, threadsRead, openCount, selectedThreads, marks.hidden, marks.kept]
  )
  const deleteAvailability = facade.deleteThread
    ? (input.deleteAvailability ?? facade.threadDeletion?.() ?? 'available')
    : null
  const tools = usePodThreadActions({
    facade,
    marks,
    removeThread: threads.removeThread,
    deleteAvailability,
    forgetThread: botList.forgetThread,
    reloadBots: botList.reload,
    showToast: input.showToast,
    onDone: () => setShown(null)
  })
  const needsOf = (botId: string, thread: PodThread) =>
    podThreadNeeds(thread, botId === selectedBotId ? counts : null)

  return {
    marks,
    marksOf,
    changesOf: threads.changesOf,
    shelves,
    threadsRead,
    countedBots,
    /** The open bot's open chats: read once its chats are, the list's count until then. */
    chatCount: threadsRead
      ? openCount
      : (countedBots.find((each) => each.id === selectedBotId)?.chatCount ?? openCount),
    tools,
    deleteAvailability,
    shown,
    needsOf,
    close: () => setShown(null),
    /** Opens a chat's tidy-up sheet (Home's note, for Home). */
    open: (botId: string, picked: PodThread, origin: PodFocusTarget) => {
      input.closeMenu()
      const botMarks = marksOf(botId)
      const kept = botMarks.kept.has(picked.itemsChatId) || botMarks.kept.has(picked.chatId)
      setShown({
        target: {
          botId,
          thread: picked,
          shelf: podThreadShelf(picked, botId === selectedBotId ? counts : null, botMarks),
          closable: !picked.home && !podThreadIsTerminalRun(picked) && (picked.tab === true || kept)
        },
        origin
      })
    },
    /** A chat opened from the history or the hidden ones becomes an open tab on this phone. */
    markPicked: (botId: string, picked: PodThread, shelf: PodThreadShelf) => {
      if (picked.home || shelf === 'open') {
        return
      }
      if (shelf === 'hidden') {
        marks.unhide(botId, [picked.itemsChatId])
      }
      marks.keep(botId, [picked.itemsChatId])
    }
  }
}

/** The tidy-up sheet of the chat a long press picked, over whatever sheet is open. */
export function PodChatTidySheet(props: {
  tidy: PodChatTidy
  now: number
  creatingThread: boolean
  topInset: number
  bottomInset: number
  onNewThread: (botId: string) => void
  onOpenHistory: (botId: string, origin: PodFocusTarget) => void
}) {
  const { tidy } = props
  const shown = tidy.shown
  const bot = shown ? tidy.countedBots.find((each) => each.id === shown.target.botId) : undefined
  if (!shown || !bot) {
    return null
  }
  const { botId, thread } = shown.target
  return (
    <PodThreadActionSheet
      key={thread.chatId}
      bot={bot}
      target={shown.target}
      needs={tidy.needsOf(botId, thread)}
      now={props.now}
      deletion={tidy.deleteAvailability}
      creatingThread={props.creatingThread}
      topInset={props.topInset}
      bottomInset={props.bottomInset}
      origin={shown.origin}
      onClose={tidy.close}
      onCloseTab={() => tidy.tools.closeTab(botId, thread)}
      onHide={() => tidy.tools.hide(botId, thread)}
      onUnhide={() => tidy.tools.unhide(botId, thread)}
      onDelete={() => tidy.tools.remove(botId, thread)}
      onNewThread={() => {
        tidy.close()
        props.onNewThread(botId)
      }}
      onOpenHistory={() => {
        tidy.close()
        props.onOpenHistory(botId, shown.origin)
      }}
    />
  )
}
