// Which replies hands-free reads on its own: only a bot reply that finishes in the open chat after
// the chat was on screen, and only once its turn is over. What a chat already had when it opened,
// what a host snapshot brings back (a reload, a reconnect), older rows that land above the newest
// row shown, and anything that finished while hands-free was off stay unread. While the bot is
// still replying nothing is read. A turn is read by its answer alone: the journal's record of the
// turn (`replyTurns`, taken before the chat hides NO_REPLY) names its last text row, so its
// progress ("調べています。") is never read, and a turn that ended in NO_REPLY or stopped short
// (interrupted, cancelled, failed, superseded) reads nothing, even when its quiet words and its end
// come in the same update as that progress finishing. A reply seen while it was still being
// written, or while its turn was still running, is read when that turn ends with it as its answer,
// even if a snapshot brings the end, and even when the row itself was drawn finished an update
// before (the journal named the progress row as the turn's, the answer as `unknown`). A row seen in
// a running turn is read only as that turn's answer, by what its record or the host says: never when
// the chat loses track of the turn (the row turns `unknown`, or its turn is judged by its rows alone),
// since the turn may have stopped short where the chat couldn't see. Pure, so each rule is
// unit-tested.
import { isQuietBotResult } from '../../../../src/shared/bot-quiet-result'
import type { PodMessage, PodTextMessage, PodTranscript } from '../core/pod-chat-model'
import { podSpeechText } from './pod-speech-text'
import { podSpeechRowPart, type PodSpeechRowPart } from './pod-speech-turns'

/** A turn's answer; a row whose turn isn't known (the demo host keeps none) is read as before, the
 *  last to finish in an update. */
const READ_ON_ITS_OWN: ReadonlySet<PodSpeechRowPart> = new Set(['answer', 'unknown'])

export type PodSpeechAutoplay = {
  chatId: string | null
  /** The first transcript of the chat has been seen. */
  primed: boolean
  /** Every row the chat showed before this update: a row new to it below the last of them arrived
   *  now, and one new to it above that row is an older row loading in. */
  shown: ReadonlySet<string>
  /** Replies seen while they were still being written or their turn was still running, until
   *  they finish. */
  writing: ReadonlySet<string>
  /** Of those, the ones seen in a running turn. */
  held: ReadonlySet<string>
  /** The host's latest whole-chat snapshot, by identity. */
  snapshot: unknown
}

export const POD_SPEECH_AUTOPLAY_START: PodSpeechAutoplay = {
  chatId: null,
  primed: false,
  shown: new Set(),
  writing: new Set(),
  held: new Set(),
  snapshot: null
}

function isRunning(message: PodMessage, replyTurns: PodTranscript['replyTurns']): boolean {
  return (
    message.kind === 'text' &&
    message.role === 'assistant' &&
    podSpeechRowPart(message, replyTurns) === 'running'
  )
}

/** A bot row still being written, or one of the turn still running, whatever the row shows. */
function isWriting(message: PodMessage, replyTurns: PodTranscript['replyTurns']): boolean {
  return (
    message.kind === 'text' &&
    message.role === 'assistant' &&
    (message.streaming || isRunning(message, replyTurns))
  )
}

/** A finished reply hands-free may read; one seen in a running turn (`held`) only as the answer its
 *  turn's record or the host says it ended with. */
function readsOnItsOwn(
  message: PodTextMessage,
  replyTurns: PodTranscript['replyTurns'],
  held: boolean
): boolean {
  const part = podSpeechRowPart(message, replyTurns)
  return held
    ? part === 'answer' && replyTurns?.get(message.id)?.guessed !== true
    : READ_ON_ITS_OWN.has(part)
}

function finishedReply(message: PodMessage): message is PodTextMessage {
  return (
    message.kind === 'text' &&
    message.role === 'assistant' &&
    !message.streaming &&
    !isQuietBotResult(message.text) &&
    podSpeechText(message.text).length > 0
  )
}

/**
 * One transcript update: the state to keep, and the reply to read now (at most one, the last answer
 * to finish in this update, since several finishing together are a replay).
 */
export function podSpeechAutoplayStep(
  state: PodSpeechAutoplay,
  input: {
    chatId: string | null
    transcript: PodTranscript | null
    /** Changes identity with every whole-chat snapshot from the host. */
    snapshot: unknown
    enabled: boolean
  }
): { state: PodSpeechAutoplay; replies: PodTextMessage[] } {
  const base =
    input.chatId === state.chatId ? state : { ...POD_SPEECH_AUTOPLAY_START, chatId: input.chatId }
  const transcript =
    input.chatId !== null && input.transcript?.chatId === input.chatId ? input.transcript : null
  if (!transcript) {
    return { state: base, replies: [] }
  }
  const { messages } = transcript
  // A snapshot (or the chat's first transcript) brings rows back, none of them newly arrived.
  const replaced = !base.primed || input.snapshot !== base.snapshot
  let tail = -1
  messages.forEach((message, index) => {
    if (base.shown.has(message.id)) {
      tail = index
    }
  })
  const shown = new Set<string>()
  const writing = new Set<string>()
  const held = new Set<string>()
  let answer: PodTextMessage | null = null
  messages.forEach((message, index) => {
    shown.add(message.id)
    if (isWriting(message, transcript.replyTurns)) {
      writing.add(message.id)
      if (base.held.has(message.id) || isRunning(message, transcript.replyTurns)) {
        held.add(message.id)
      }
      return
    }
    const arrived = !replaced && !base.shown.has(message.id) && index > tail
    const finishedNow = base.writing.has(message.id) || arrived
    if (
      finishedNow &&
      input.enabled &&
      !transcript.replying &&
      finishedReply(message) &&
      readsOnItsOwn(message, transcript.replyTurns, base.held.has(message.id))
    ) {
      answer = message
    }
  })
  return {
    state: { chatId: base.chatId, primed: true, shown, writing, held, snapshot: input.snapshot },
    replies: answer ? [answer] : []
  }
}
