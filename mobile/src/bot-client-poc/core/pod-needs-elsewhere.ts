import { needsJa } from '../locales/pod-needs-ja'
import type { PodNeedsYouRow, PodThread } from './pod-chat-model'
import { podThreadIsTerminalRun, type PodThreadShelves } from './pod-thread-shelves'

export type PodElsewhereWhere = keyof typeof needsJa.where
export type PodElsewhereEntry =
  | {
      kind: 'item'
      row: PodNeedsYouRow
      where: PodElsewhereWhere
      thread: PodThread | null
      landsInHome: boolean | null
    }
  | { kind: 'chat-prompt'; where: 'hidden' | 'off-tab'; thread: PodThread }
export type PodNeedsElsewhere = { entries: PodElsewhereEntry[]; count: number }

export function podNeedsYouCounts(rows: readonly PodNeedsYouRow[]) {
  const counts = new Map<string, number>()
  for (const { chat } of rows) {
    counts.set(chat.id, (counts.get(chat.id) ?? 0) + 1)
  }
  return counts
}

export function podElsewhereOrigin(entry: PodElsewhereEntry) {
  const title = entry.thread?.title || (entry.kind === 'item' && entry.row.chat.title)
  return needsJa.where[entry.where] + (title ? `「${title}」` : '')
}

export function podElsewherePreview(entry: PodElsewhereEntry) {
  return entry.kind === 'item'
    ? `#${entry.row.itemNumber} ${entry.row.gist || entry.row.itemTitle}`
    : entry.thread.title
}

function activity(entry: PodElsewhereEntry) {
  return entry.kind === 'item' ? entry.row.lastActivityAt : entry.thread.lastActiveAt
}

export function podNeedsElsewhere(input: {
  rows: readonly PodNeedsYouRow[]
  tabs: readonly PodThread[]
  shelves: PodThreadShelves
  currentItemsChatId: string | null
  gone: ReadonlySet<string>
  threadsRead: boolean
}): PodNeedsElsewhere {
  const { rows, tabs, shelves, currentItemsChatId, gone, threadsRead } = input
  const visible = new Set(tabs.map((t) => t.itemsChatId))
  if (currentItemsChatId) {
    visible.add(currentItemsChatId)
  }
  const hidden = new Map(shelves.hidden.map((t) => [t.itemsChatId, t]))
  const other = new Map([...shelves.open, ...shelves.past].map((t) => [t.itemsChatId, t]))
  const entries: PodElsewhereEntry[] = []
  const represented = new Set<string>()
  for (const row of rows) {
    const { id } = row.chat
    represented.add(id)
    if (visible.has(id)) {
      continue
    }
    const thread = hidden.get(id) ?? other.get(id)
    if (row.chat.gone || gone.has(id)) {
      entries.push({ kind: 'item', row, where: 'deleted', thread: null, landsInHome: true })
    } else if (thread) {
      const terminal = podThreadIsTerminalRun(thread)
      const where = hidden.has(id)
        ? 'hidden'
        : terminal
          ? 'terminal'
          : thread.closed
            ? 'ended'
            : 'off-tab'
      entries.push({
        kind: 'item',
        row,
        where,
        thread: terminal ? null : thread,
        landsInHome: terminal ? null : thread.closed
      })
    } else if (threadsRead) {
      entries.push({ kind: 'item', row, where: 'unlisted', thread: null, landsInHome: null })
    }
  }
  for (const [where, threads] of [
    ['hidden', hidden.values()],
    ['off-tab', shelves.open]
  ] as const) {
    for (const thread of threads) {
      const id = thread.itemsChatId
      if (
        thread.live === 'needs-you' &&
        !visible.has(id) &&
        !represented.has(id) &&
        !gone.has(id) &&
        !podThreadIsTerminalRun(thread)
      ) {
        represented.add(id)
        entries.push({ kind: 'chat-prompt', where, thread })
      }
    }
  }
  entries.sort((a, b) => activity(b) - activity(a))
  return { entries, count: entries.length }
}
