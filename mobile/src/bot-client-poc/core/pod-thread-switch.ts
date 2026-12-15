import type { PodThread } from './pod-chat-model'
import { normalizePodQuery } from './pod-bot-list'
import { podThreadWorkers } from './pod-workers'

export type PodThreadFilter = 'open' | 'past' | 'run' | 'needs' | 'hidden'
export type PodThreadCounts = ReadonlyMap<string, number> | null

/** The chats of one bot by shelf (podThreadShelves); kept structural so this module needs none. */
type Shelved = {
  open: readonly PodThread[]
  past: readonly PodThread[]
  hidden: readonly PodThread[]
}
export type PodShelvedThread = { thread: PodThread; shelf: keyof Shelved }

const POD_QUICK_MAX = 8
const RUN_SUFFIX = /\brun\s+(\d+)\s*$/i

/** An automation's run: the host says so; an older host's `run N` title says it too. */
export function podThreadIsRun(thread: PodThread): boolean {
  return (
    !thread.home &&
    (thread.origin === 'automation' || thread.run !== undefined || RUN_SUFFIX.test(thread.title))
  )
}

export function podThreadNeeds(thread: PodThread, counts: PodThreadCounts): number {
  return Math.max(counts?.get(thread.itemsChatId) ?? 0, thread.live === 'needs-you' ? 1 : 0)
}

export function podThreadTitle(thread: PodThread): string {
  return thread.home ? 'Home' : thread.title
}

export function podQuickTitle(thread: PodThread): string {
  const run = !thread.home && RUN_SUFFIX.exec(thread.title)
  if (!run) {
    return podThreadTitle(thread)
  }
  return `#${run[1]} ${thread.title.slice(0, run.index).trim()}`.trim()
}

/**
 * What the chat sheet lists for a filter. Open and past list their own shelf until something is
 * typed; a search then looks through both, so an old run is found without leaving the open chats.
 * Hidden chats also appear under Needs you.
 */
export function podFilteredThreads(
  shelves: Shelved,
  counts: PodThreadCounts,
  filter: PodThreadFilter,
  query: string
): PodShelvedThread[] {
  const needle = normalizePodQuery(query)
  const on = (shelf: keyof Shelved) =>
    shelves[shelf].map((thread): PodShelvedThread => ({ thread, shelf }))
  const across = needle.length > 0 || filter === 'run' || filter === 'needs'
  const listed =
    filter === 'hidden'
      ? on('hidden')
      : across
        ? [...on('open'), ...on('past'), ...(filter === 'needs' ? on('hidden') : [])]
        : on(filter === 'past' ? 'past' : 'open')
  return listed.filter(({ thread }) => {
    if (filter === 'needs' && !podThreadNeeds(thread, counts)) {
      return false
    }
    if (filter === 'run' && !podThreadIsRun(thread)) {
      return false
    }
    return (
      !needle ||
      [podThreadTitle(thread), thread.preview ?? ''].some((value) =>
        normalizePodQuery(value).includes(needle)
      )
    )
  })
}

/** The quick bar's chats: the open ones (and the one shown, even from the history), Home first,
 *  then the one shown, waiting, replying or with a worker at work, newest. */
export function podQuickThreads(
  open: readonly PodThread[],
  current: PodThread | null,
  counts: PodThreadCounts
): PodThread[] {
  const rank = (thread: PodThread) => {
    if (thread.home) {
      return 0
    }
    if (thread.chatId === current?.chatId) {
      return 1
    }
    if (podThreadNeeds(thread, counts)) {
      return 2
    }
    if (thread.live === 'replying' || podThreadWorkers(thread).active > 0) {
      return 3
    }
    return 4
  }
  const shown =
    current && !open.some((thread) => thread.chatId === current.chatId) ? [...open, current] : open
  return [...shown]
    .sort((a, b) => rank(a) - rank(b) || b.lastActiveAt - a.lastActiveAt)
    .slice(0, POD_QUICK_MAX)
}

export function podSwitchableThreads(
  threads: readonly PodThread[],
  homeId: string | null,
  picked: PodThread | null,
  createdIds: readonly string[]
): readonly PodThread[] {
  const known =
    picked && !threads.some((thread) => thread.chatId === picked.chatId)
      ? [...threads, picked]
      : threads
  const home = known.some((thread) => thread.home) ? null : homeId
  // The host can acknowledge a new chat before its next chat tree includes it.
  const pending = [...new Set(home ? [home, ...createdIds] : createdIds)].filter(
    (id) => !known.some((thread) => thread.chatId === id)
  )
  if (!pending.length) {
    return known
  }
  return [
    ...known,
    ...pending.map((chatId) => ({
      chatId,
      itemsChatId: chatId,
      home: chatId === home,
      title: chatId === home ? 'Home' : '新しいチャット',
      lastActiveAt: 0,
      live: 'idle' as const,
      closed: false,
      preview: null
    }))
  ]
}
