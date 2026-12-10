import type { PodThread } from './pod-chat-model'
import { normalizePodQuery } from './pod-bot-list'

export type PodThreadFilter = 'all' | 'conversation' | 'run' | 'needs'
export type PodThreadCounts = ReadonlyMap<string, number> | null

const RUN_SUFFIX = /\brun\s+(\d+)\s*$/i

export function podThreadIsRun(thread: PodThread): boolean {
  return !thread.home && RUN_SUFFIX.test(thread.title)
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

export function podFilteredThreads(
  threads: readonly PodThread[],
  counts: PodThreadCounts,
  filter: PodThreadFilter,
  query: string
): PodThread[] {
  const needle = normalizePodQuery(query)
  return threads.filter((thread) => {
    if (filter === 'needs' && !podThreadNeeds(thread, counts)) {
      return false
    }
    if (filter === 'run' && !podThreadIsRun(thread)) {
      return false
    }
    if (filter === 'conversation' && podThreadIsRun(thread)) {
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

export function podQuickThreads(
  threads: readonly PodThread[],
  current: string | null,
  counts: PodThreadCounts
): PodThread[] {
  const rank = (thread: PodThread) => {
    if (thread.home) {
      return 0
    }
    if (thread.chatId === current) {
      return 1
    }
    if (podThreadNeeds(thread, counts)) {
      return 2
    }
    if (thread.live === 'replying') {
      return 3
    }
    return 4
  }
  return threads
    .filter((thread) => rank(thread) < 4 || (!thread.closed && !podThreadIsRun(thread)))
    .sort((a, b) => rank(a) - rank(b) || b.lastActiveAt - a.lastActiveAt)
    .slice(0, 5)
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
