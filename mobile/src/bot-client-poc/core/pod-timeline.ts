// How a chat reads down the screen: a quiet time line where a day starts or after a pause, rows from
// one side kept close, and more room where the turn passes. Pure, so the rules are tested without
// a renderer.
import type { PodMessage } from './pod-chat-model'

/** A pause this long (or a new day) earns a time line above the next row. */
export const POD_TIMELINE_PAUSE_MS = 30 * 60_000

export type PodTimelineSide = 'user' | 'bot'

/** Space above a row: none under a time line or at the top, close in a run, wider at a turn. */
export type PodTimelineGap = 'none' | 'group' | 'turn'

export type PodTimelineEntry =
  | { kind: 'time'; id: string; label: string }
  | { kind: 'message'; message: PodMessage; gap: PodTimelineGap; side: PodTimelineSide }

export function podSideOf(message: PodMessage): PodTimelineSide {
  return (message.kind === 'text' || message.kind === 'image') && message.role === 'user'
    ? 'user'
    : 'bot'
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/** 今日 8:05 / 昨日 21:10 / 12/4 9:00 / 2025/12/4 9:00, in the phone's own time zone. */
export function podTimeLabel(at: number, now: number): string {
  const when = new Date(at)
  const today = new Date(now)
  const clock = `${when.getHours()}:${String(when.getMinutes()).padStart(2, '0')}`
  if (sameDay(when, today)) {
    return `今日 ${clock}`
  }
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(when, yesterday)) {
    return `昨日 ${clock}`
  }
  const day = `${when.getMonth() + 1}/${when.getDate()}`
  return when.getFullYear() === today.getFullYear()
    ? `${day} ${clock}`
    : `${when.getFullYear()}/${day} ${clock}`
}

export function podTimeline(messages: readonly PodMessage[], now: number): PodTimelineEntry[] {
  const entries: PodTimelineEntry[] = []
  let lastAt: number | null = null
  let lastSide: PodTimelineSide | null = null
  for (const message of messages) {
    const at = message.at !== null && Number.isFinite(message.at) ? message.at : null
    const paused =
      at !== null &&
      (lastAt === null ||
        !sameDay(new Date(at), new Date(lastAt)) ||
        at - lastAt >= POD_TIMELINE_PAUSE_MS)
    if (paused) {
      entries.push({ kind: 'time', id: `time:${message.id}`, label: podTimeLabel(at, now) })
    }
    const side = podSideOf(message)
    const gap: PodTimelineGap =
      paused || lastSide === null ? 'none' : side === lastSide ? 'group' : 'turn'
    entries.push({ kind: 'message', message, gap, side })
    if (at !== null) {
      lastAt = at
    }
    lastSide = side
  }
  return entries
}
