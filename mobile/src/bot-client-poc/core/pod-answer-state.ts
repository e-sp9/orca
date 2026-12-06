// A card answered on this phone, from the tap until the host's own copy agrees. It reads as answered
// at once, in one of three phases: `submitting` (sent, no reply yet), `unknown` (the reply never came,
// so it may or may not have landed) and `confirmed` (the host took it). A refusal drops it. An
// `unknown` answer is checked against the host's next fresh read: when that read still lists the
// card as waiting, the answer never landed, so the card opens again to be answered once more.
import { podPromptAnsweredLocally } from './pod-ask-answer'
import type { PodMessage, PodPromptMessage, PodPromptPick, PodWriteOutcome } from './pod-chat-model'

export type PodAnswerPhase = 'submitting' | 'unknown' | 'confirmed'

export type PodLocalAnswer = {
  phase: PodAnswerPhase
  /** The card as answered here, drawn over the host's waiting copy. */
  shown: PodPromptMessage
  /** When the host's reply (or its absence) settled the phase; null while submitting. */
  settledSeq: number | null
}

let sequence = 0

export function nextPodSequence(): number {
  return ++sequence
}

export type PodLocalAnswers = ReadonlyMap<string, PodLocalAnswer>

/** One read of the host's cards: when the read was asked for, and what it returned. */
export type PodHostCardRead = { startedSeq: number; messages: readonly PodMessage[] }

export function podAnswerSubmitting(
  answers: PodLocalAnswers,
  prompt: PodPromptMessage,
  pick: PodPromptPick
): PodLocalAnswers {
  return new Map(answers).set(prompt.id, {
    phase: 'submitting',
    shown: podPromptAnsweredLocally(prompt, pick),
    settledSeq: null
  })
}

/** The host's reply to an answer: accepted confirms it, unknown leaves it in doubt, rejected drops it. */
export function podAnswerSettled(
  answers: PodLocalAnswers,
  promptId: string,
  outcome: PodWriteOutcome,
  seq: number
): PodLocalAnswers {
  const current = answers.get(promptId)
  if (!current) {
    return answers
  }
  const next = new Map(answers)
  if (outcome.status === 'rejected') {
    next.delete(promptId)
  } else {
    next.set(promptId, {
      ...current,
      phase: outcome.status === 'accepted' ? 'confirmed' : 'unknown',
      settledSeq: seq
    })
  }
  return next
}

function waiting(message: PodMessage): boolean {
  return (
    (message.kind === 'ask' || message.kind === 'approval' || message.kind === 'item-ask') &&
    message.state === 'pending'
  )
}

/**
 * Opens again every `unknown` answer whose card a read asked for after the answer settled still
 * lists as waiting. A read that started earlier proves nothing (it may predate the answer), and a
 * `submitting` or `confirmed` answer is left alone. Returns the same map when nothing changed.
 */
export function podReopenUnlanded(
  answers: PodLocalAnswers,
  read: PodHostCardRead
): { answers: PodLocalAnswers; reopened: string[] } {
  const reopened: string[] = []
  let next: Map<string, PodLocalAnswer> | undefined
  for (const message of read.messages) {
    const local = answers.get(message.id)
    if (
      local?.phase === 'unknown' &&
      local.settledSeq !== null &&
      read.startedSeq > local.settledSeq
    ) {
      if (waiting(message)) {
        next ??= new Map(answers)
        reopened.push(message.id)
        next.delete(message.id)
      } else if ('state' in message && message.state === 'answered') {
        next ??= new Map(answers)
        next.set(message.id, { ...local, phase: 'confirmed' })
      }
    }
  }
  return { answers: next ?? answers, reopened }
}

/** The cards to draw as answered, for podShownMessages. */
export function podAnsweredHere(answers: PodLocalAnswers): ReadonlyMap<string, PodPromptMessage> {
  const shown = new Map<string, PodPromptMessage>()
  for (const [id, local] of answers) {
    shown.set(id, local.shown)
  }
  return shown
}

/** Only a refusal or a fresh pending card allows another answer. */
export function podAnswerBlocked(answers: PodLocalAnswers, promptId: string): boolean {
  return answers.has(promptId)
}
