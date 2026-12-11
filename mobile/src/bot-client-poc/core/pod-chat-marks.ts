// What this phone keeps about a host's chats between runs, per bot and by stable chat id: the chats
// hidden from its lists (`podchat.hiddenChats.v1`) and the side chats it opened as tabs
// (`podchat.openSubchats.v1`). Each host has keys of its own, the demo host too. Whatever storage
// hands back is sanitized: bad JSON or a foreign shape reads as "nothing saved", and a list that
// grew past its cap keeps its newest ids.
import type { PodThreadMarks } from './pod-thread-shelves'
import { createPodJsonStore, type PodKeyValueStorage, type PodStore } from './pod-stored'

/** Per bot id, the chat ids marked, oldest first. */
export type PodChatMarks = ReadonlyMap<string, readonly string[]>

export type PodChatMarkOp = { kind: 'add' | 'remove'; botId: string; ids: readonly string[] }

export const POD_CHAT_MARKS_EMPTY: PodChatMarks = new Map()

export const POD_HIDDEN_CHATS_STORAGE_KEY = 'podchat.hiddenChats.v1'
export const POD_OPEN_SUBCHATS_STORAGE_KEY = 'podchat.openSubchats.v1'
/** The demo host's marks, kept apart so a demo never hides the paired desktop's chats. */
export const POD_HIDDEN_CHATS_DEMO_STORAGE_KEY = 'podchat.demo.hiddenChats.v1'
export const POD_OPEN_SUBCHATS_DEMO_STORAGE_KEY = 'podchat.demo.openSubchats.v1'

/** A sweep of a busy bot's history can hide hundreds of runs; a phone opens only a few tabs. */
const HIDDEN_PER_BOT = 2000
const OPEN_PER_BOT = 40
const BOTS_MAX = 200

export function podHostChatMarksKey(base: string, hostId: string): string {
  return `${base}.${encodeURIComponent(hostId)}`
}

function applyCapped(cap: number) {
  return (marks: PodChatMarks, op: PodChatMarkOp): PodChatMarks => {
    const ids = op.ids.filter((id) => id.length > 0)
    const before = marks.get(op.botId) ?? []
    const after =
      op.kind === 'add'
        ? [...before.filter((id) => !ids.includes(id)), ...new Set(ids)].slice(-cap)
        : before.filter((id) => !ids.includes(id))
    if (after.length === before.length && after.every((id, index) => id === before[index])) {
      return marks
    }
    const next = new Map(marks)
    next.delete(op.botId)
    if (after.length > 0) {
      next.set(op.botId, after)
    }
    return next.size > BOTS_MAX ? new Map([...next].slice(-BOTS_MAX)) : next
  }
}

export const applyPodHiddenChatsOp = applyCapped(HIDDEN_PER_BOT)
export const applyPodOpenSubchatsOp = applyCapped(OPEN_PER_BOT)

/** The saved marks, or null when nothing (readable) was saved. */
export function parsePodChatMarks(raw: string | null): PodChatMarks | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null
    }
    const marks = new Map<string, readonly string[]>()
    for (const [botId, ids] of Object.entries(value)) {
      if (botId.length === 0 || !Array.isArray(ids)) {
        continue
      }
      const kept = [
        ...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))
      ].slice(-HIDDEN_PER_BOT)
      if (kept.length > 0) {
        marks.set(botId, kept)
      }
    }
    return new Map([...marks].slice(-BOTS_MAX))
  } catch {
    return null
  }
}

export function serializePodChatMarks(marks: PodChatMarks): string {
  return JSON.stringify(Object.fromEntries(marks))
}

export function createPodChatMarkStore(
  storage: PodKeyValueStorage,
  key: string
): PodStore<PodChatMarks> {
  return createPodJsonStore<PodChatMarks>(storage, key, {
    parse: parsePodChatMarks,
    serialize: serializePodChatMarks
  })
}

/** One bot's marks as the shelves read them. */
export function podBotThreadMarks(
  hidden: PodChatMarks,
  kept: PodChatMarks,
  botId: string | null,
  extraKept: readonly string[] = []
): PodThreadMarks {
  return {
    hidden: new Set(botId === null ? [] : (hidden.get(botId) ?? [])),
    kept: new Set([...(botId === null ? [] : (kept.get(botId) ?? [])), ...extraKept])
  }
}
