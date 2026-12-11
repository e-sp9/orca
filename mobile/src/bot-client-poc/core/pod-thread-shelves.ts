// Which of a bot's chats are open now and which are history, the same way on every screen: the
// list's badge, the quick bar over a chat, the profile and the chat sheet all count `open`.
// Open is what the desktop's sidebar lists (Home, and a chat whose tab is open), a chat replying,
// waiting on the person or with a worker not yet settled, and a chat this phone made or opened as a
// tab. The rest (finished runs, mail chats whose tab closed, ended chats) is history. A chat hidden on
// this phone leaves both.
import type { PodBotChatIds, PodThread } from './pod-chat-model'
import { podThreadIsRun, podThreadNeeds, type PodThreadCounts } from './pod-thread-switch'
import { podThreadHasWorkers } from './pod-workers'

/** This phone's marks on one bot's chats, by stable chat id: hidden from the lists, and kept open
 *  as tabs here (made here, or opened from the history). */
export type PodThreadMarks = { hidden: ReadonlySet<string>; kept: ReadonlySet<string> }

export const POD_NO_THREAD_MARKS: PodThreadMarks = { hidden: new Set(), kept: new Set() }

export type PodThreadShelf = 'open' | 'past' | 'hidden'

export type PodThreadShelves = {
  open: PodThread[]
  past: PodThread[]
  hidden: PodThread[]
}

/** A run that only has a terminal: listed, but there is no conversation to open or delete. */
export function podThreadIsTerminalRun(thread: PodThread): boolean {
  return thread.run !== undefined
}

function marked(ids: ReadonlySet<string>, thread: PodThread): boolean {
  return ids.has(thread.itemsChatId) || ids.has(thread.chatId)
}

/**
 * Open on the host's own say: the current Home (even with no tab, as after a restart), a chat with
 * a desktop tab, one replying or waiting on the person, or one whose worker hasn't settled (its tab
 * closed or not: the work it started is still out). A host that never says about tabs keeps every
 * open conversation, as the desktop's sidebar does for it; one that says `tab: false` has its
 * finished runs and mail chats in the history.
 */
export function podThreadHostOpen(thread: PodThread, needs = 0): boolean {
  if (thread.closed || podThreadIsTerminalRun(thread)) {
    return false
  }
  if (
    thread.home ||
    thread.tab === true ||
    thread.live !== 'idle' ||
    needs > 0 ||
    podThreadHasWorkers(thread)
  ) {
    return true
  }
  return thread.tab === undefined && thread.origin !== 'automation'
}

/** Sorts a bot's chats (in the list's order) onto their shelves. */
export function podThreadShelves(
  threads: readonly PodThread[],
  counts: PodThreadCounts,
  marks: PodThreadMarks
): PodThreadShelves {
  const shelves: PodThreadShelves = { open: [], past: [], hidden: [] }
  for (const thread of threads) {
    shelves[podThreadShelf(thread, counts, marks)].push(thread)
  }
  return shelves
}

export function podThreadShelf(
  thread: PodThread,
  counts: PodThreadCounts,
  marks: PodThreadMarks
): PodThreadShelf {
  if (!thread.home && marked(marks.hidden, thread)) {
    return 'hidden'
  }
  const kept = !podThreadIsTerminalRun(thread) && marked(marks.kept, thread)
  return kept || podThreadHostOpen(thread, podThreadNeeds(thread, counts)) ? 'open' : 'past'
}

/** The bot's open and past chat ids for the list, before this phone's marks. */
export function podBotChatIds(threads: readonly PodThread[]): PodBotChatIds {
  const open: string[] = []
  const past: string[] = []
  for (const thread of threads) {
    if (podThreadHostOpen(thread)) {
      open.push(thread.itemsChatId)
    } else if (!podThreadIsTerminalRun(thread)) {
      past.push(thread.itemsChatId)
    }
  }
  return { open, past }
}

/** How many chats a bot has open with this phone's marks: the list's badge. */
export function podBotOpenCount(ids: PodBotChatIds, marks: PodThreadMarks): number {
  const shown = (id: string) => !marks.hidden.has(id)
  return (
    ids.open.filter(shown).length + ids.past.filter((id) => marks.kept.has(id) && shown(id)).length
  )
}

/** Quiet history a sweep may hide: never Home, the open chat, nor one replying, waiting or with a
 *  worker not yet settled. */
export function podBulkHideCandidates(
  past: readonly PodThread[],
  counts: PodThreadCounts,
  currentChatId: string | null
): PodThread[] {
  if (counts === null) {
    return []
  }
  return past.filter(
    (thread) =>
      !thread.home &&
      thread.chatId !== currentChatId &&
      thread.itemsChatId !== currentChatId &&
      thread.live === 'idle' &&
      !podThreadHasWorkers(thread) &&
      podThreadNeeds(thread, counts) === 0
  )
}

/** Delete is offered for a conversation of the owner's that the host would let go: never the live
 *  Home (the bot's or another person's), a group room's chat, nor a terminal-only run. */
export function podThreadOffersDelete(thread: PodThread): boolean {
  if (thread.home || thread.groupRoom || podThreadIsTerminalRun(thread)) {
    return false
  }
  return !(thread.homeOf !== undefined && !thread.closed)
}

/** The short mark a history row carries when it shows beside open chats (a search, a filter). */
export function podThreadPastBadge(thread: PodThread, shelf: PodThreadShelf): string | null {
  if (shelf === 'hidden') {
    return '非表示'
  }
  if (shelf === 'open') {
    return null
  }
  if (podThreadIsTerminalRun(thread)) {
    return 'ターミナル実行'
  }
  if (thread.closed) {
    return '終了'
  }
  return podThreadIsRun(thread) ? '定期実行' : '過去'
}
