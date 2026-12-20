// Which replies hands-free reads on its own: only a bot reply that finishes in the open chat after
// the chat was on screen. What a chat already had when it opened, what a host snapshot brings back
// (a reload, a reconnect), older rows that land above the newest one, and anything that finished
// while hands-free was off stay unread; a reply seen while it was still being written is read when
// it finishes, even if a snapshot brings its end. Pure, so each rule is unit-tested.
import { isQuietBotResult } from '../../../../src/shared/bot-quiet-result'
import type { PodMessage, PodTextMessage, PodTranscript } from '../core/pod-chat-model'
import { podSpeechText } from './pod-speech-text'

export type PodSpeechAutoplay = {
  chatId: string | null
  /** The first transcript of the chat has been seen. */
  primed: boolean
  /** Rows that were there already: never read on their own. */
  known: ReadonlySet<string>
  /** Replies seen while they were still being written. */
  witnessed: ReadonlySet<string>
  /** Replies already handed to the speaker. */
  read: ReadonlySet<string>
  /** The host's latest whole-chat snapshot, by identity. */
  snapshot: unknown
}

export const POD_SPEECH_AUTOPLAY_START: PodSpeechAutoplay = {
  chatId: null,
  primed: false,
  known: new Set(),
  witnessed: new Set(),
  read: new Set(),
  snapshot: null
}

/** At most this many replies finishing in one update are taken as live; more is a replay. */
const BATCH_LIMIT = 2

function writing(message: PodMessage): boolean {
  return message.kind === 'text' && message.role === 'assistant' && message.streaming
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
  const messages =
    input.chatId !== null && input.transcript?.chatId === input.chatId
      ? input.transcript.messages
      : null
  if (!messages) {
    return { state: base, replies: [] }
  }
  const witnessed = new Set(base.witnessed)
  for (const message of messages) {
    if (writing(message)) {
      witnessed.add(message.id)
    }
  }
  const known = new Set(base.known)
  if (!base.primed || input.snapshot !== base.snapshot) {
    for (const message of messages) {
      if (!witnessed.has(message.id)) {
        known.add(message.id)
      }
    }
  }
  if (!input.enabled) {
    for (const message of messages) {
      if (!writing(message)) {
        known.add(message.id)
      }
    }
  }
  const next = { ...base, primed: true, known, witnessed, snapshot: input.snapshot }
  if (!base.primed || !input.enabled) {
    return { state: next, replies: [] }
  }
  let lastKnown = -1
  messages.forEach((message, index) => {
    if (known.has(message.id)) {
      lastKnown = index
    }
  })
  const read = new Set(base.read)
  const replies: PodTextMessage[] = []
  messages.forEach((message, index) => {
    if (known.has(message.id) || read.has(message.id)) {
      return
    }
    if (index < lastKnown && !witnessed.has(message.id)) {
      known.add(message.id)
      return
    }
    if (finishedReply(message)) {
      read.add(message.id)
      replies.push(message)
    }
  })
  return {
    state: { ...next, read },
    replies: replies.length > BATCH_LIMIT ? replies.slice(-1) : replies
  }
}
