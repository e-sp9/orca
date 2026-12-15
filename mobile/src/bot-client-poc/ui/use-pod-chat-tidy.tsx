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
  botList: Pick<PodBotsRead, 'bots' | 'reload' | 'forgetThread' | 'threadsByBot' | 'readThreads'>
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
  const [picked, setPicked] = useState<{
    botId: string
    itemsChatId: string
    fallback: PodThread
    counts: PodThreadCounts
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
  const countedBots = useMemo(
    () =>
      bots.map((each): PodBot => {
        if (each.id === selectedBotId && threadsRead) {
          return { ...each, chatCount: openCount }
        }
        const botMarks = podBotThreadMarks(marks.hidden, marks.kept, each.id)
        return each.chatIds ? { ...each, chatCount: podBotOpenCount(each.chatIds, botMarks) } : each
      }),
    [bots, selectedBotId, threadsRead, openCount, marks.hidden, marks.kept]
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
    onDone: () => setPicked(null)
  })
  const needsOf = (botId: string, thread: PodThread) =>
    podThreadNeeds(thread, botId === selectedBotId ? counts : (picked?.counts ?? null))

  const shown = (() => {
    if (!picked || threads.changesOf(picked.botId).gone.has(picked.itemsChatId)) {
      return null
    }
    const { botId, itemsChatId, fallback, origin } = picked
    const latest = botList.threadsByBot.get(botId)?.threads
    const thread =
      (botId === selectedBotId ? history.threads : latest)?.find(
        (each) => each.itemsChatId === itemsChatId
      ) ?? fallback
    const botMarks = marksOf(botId)
    const kept = botMarks.kept.has(itemsChatId) || botMarks.kept.has(thread.chatId)
    const target: PodThreadActionTarget = {
      botId,
      thread,
      shelf: podThreadShelf(thread, botId === selectedBotId ? counts : null, botMarks),
      closable: !thread.home && !podThreadIsTerminalRun(thread) && (thread.tab === true || kept)
    }
    return { target, origin }
  })()

  return {
    marks,
    marksOf,
    changesOf: threads.changesOf,
    readThreads: botList.readThreads,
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
    itemNeedsOf: (botId: string, thread: PodThread) =>
      (botId === selectedBotId ? counts : picked?.counts)?.get(thread.itemsChatId) ?? 0,
    close: () => setPicked(null),
    /** Opens a chat's tidy-up sheet (Home's note, for Home). */
    open: (
      botId: string,
      thread: PodThread,
      origin: PodFocusTarget,
      historyCounts: PodThreadCounts = null
    ) => {
      input.closeMenu()
      setPicked({
        botId,
        itemsChatId: thread.itemsChatId,
        fallback: thread,
        origin,
        counts: historyCounts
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
      key={JSON.stringify([botId, thread.itemsChatId])}
      bot={bot}
      target={shown.target}
      itemNeeds={tidy.itemNeedsOf(botId, thread)}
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
