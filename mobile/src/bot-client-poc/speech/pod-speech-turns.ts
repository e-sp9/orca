import type { PodTextMessage } from '../core/pod-chat-model'
import type { PodTimelineEntry } from '../core/pod-timeline'

/** A bot turn as one reply to read: its finished text rows, keyed by the row under its heading. Its
 *  words are read only when it is played, so a streaming reply never re-reads the chat's history. */
export type PodSpeechTurn = { key: string; ids: readonly string[]; rows: readonly PodTextMessage[] }

export function podSpeechTurnText(turn: PodSpeechTurn): string {
  return turn.rows.map((row) => row.text).join('\n\n')
}

function same(a: PodSpeechTurn, b: PodSpeechTurn): boolean {
  return a.rows.length === b.rows.length && a.rows.every((row, index) => row === b.rows[index])
}

/** Each finished bot turn (the rows under one heading, until the person speaks), by the id of the
 *  row that carries the heading. A turn still being written is left out, as hands-free waits for it
 *  (pod-speech-autoplay.ts): one with a row still streaming, and while the bot is `replying`, the
 *  turn the chat ends on. A turn whose rows are the same objects as in `previous` keeps its object,
 *  so its row isn't drawn again while a reply streams. */
export function podSpeechTurns(
  entries: readonly PodTimelineEntry[],
  replying: boolean,
  previous?: ReadonlyMap<string, PodSpeechTurn>
): ReadonlyMap<string, PodSpeechTurn> {
  const turns = new Map<string, PodSpeechTurn>()
  let heading: string | null = null
  let rows: PodTextMessage[] = []
  let writing = false
  const close = () => {
    if (heading !== null && rows.length > 0 && !writing) {
      const turn = { key: `turn:${heading}`, ids: rows.map((row) => row.id), rows }
      const kept = previous?.get(heading)
      turns.set(heading, kept && same(kept, turn) ? kept : turn)
    }
    heading = null
    rows = []
    writing = false
  }
  for (const entry of entries) {
    if (entry.kind !== 'message') {
      continue
    }
    if (entry.side !== 'bot') {
      close()
      continue
    }
    if (entry.gap !== 'group') {
      close()
      heading = entry.message.id
    }
    const message = entry.message
    if (heading !== null && message.kind === 'text' && message.role === 'assistant') {
      if (message.streaming) {
        writing = true
      } else {
        rows.push(message)
      }
    }
  }
  // The bot is still at it: the turn at the end is its running one.
  if (replying) {
    heading = null
  }
  close()
  return turns
}
