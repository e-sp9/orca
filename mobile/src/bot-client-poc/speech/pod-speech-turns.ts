import type { PodTextMessage, PodTranscript } from '../core/pod-chat-model'
import type { PodTimelineEntry } from '../core/pod-timeline'

/** What a bot text row is in its turn, by the journal (`replyTurns`): its turn is still `running`;
 *  the turn ended `quiet` (in NO_REPLY), or `stopped` short of an answer (interrupted, cancelled,
 *  failed, superseded, unverifiable), so nothing of it is a reply; it is the turn's `answer`, or
 *  `progress` said before it; `unknown` when the journal names no turn for it. Hands-free reads an
 *  answer alone, and a reply's speaker reads the rows of a turn that answered. */
export type PodSpeechRowPart = 'running' | 'quiet' | 'stopped' | 'answer' | 'progress' | 'unknown'

/** A row of a turn that ended without a reply, which neither hands-free nor a speaker reads. */
function podSpeechNoReply(part: PodSpeechRowPart): boolean {
  return part === 'quiet' || part === 'stopped'
}

export function podSpeechRowPart(
  row: PodTextMessage,
  replyTurns: PodTranscript['replyTurns']
): PodSpeechRowPart {
  const turn = replyTurns?.get(row.id)
  if (!turn) {
    return 'unknown'
  }
  if (turn.end !== 'answered') {
    return turn.end
  }
  return turn.answerId === row.id ? 'answer' : 'progress'
}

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
 *  row that carries the heading, judged by the journal's turns as hands-free judges them
 *  (pod-speech-autoplay.ts): a heading with a row of a running turn, or a row still streaming, has
 *  no speaker yet, even when a new day's time line split that turn in two; rows of a turn that
 *  ended in NO_REPLY or stopped short are no reply. Where the journal names no turn and the bot is
 *  `replying`, the heading the chat ends on is taken as the running one. A turn whose rows are the
 *  same objects as in `previous` keeps its object, so its row isn't drawn again while a reply
 *  streams. */
export function podSpeechTurns(
  entries: readonly PodTimelineEntry[],
  progress: Pick<PodTranscript, 'replying' | 'replyTurns'>,
  previous?: ReadonlyMap<string, PodSpeechTurn>
): ReadonlyMap<string, PodSpeechTurn> {
  const turns = new Map<string, PodSpeechTurn>()
  let heading: string | null = null
  let rows: PodTextMessage[] = []
  let writing = false
  let unnamed = false
  const close = () => {
    if (heading !== null && rows.length > 0 && !writing) {
      const turn = { key: `turn:${heading}`, ids: rows.map((row) => row.id), rows }
      const kept = previous?.get(heading)
      turns.set(heading, kept && same(kept, turn) ? kept : turn)
    }
    heading = null
    rows = []
    writing = false
    unnamed = false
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
      const part = podSpeechRowPart(message, progress.replyTurns)
      if (message.streaming || part === 'running') {
        writing = true
      } else if (!podSpeechNoReply(part)) {
        rows.push(message)
        unnamed ||= part === 'unknown'
      }
    }
  }
  // The bot is still at it, and the journal doesn't say which rows are its running turn's.
  if (progress.replying && unnamed) {
    heading = null
  }
  close()
  return turns
}
