import { chatJa } from '../locales/pod-chat-ja'
import { podPromptAnsweredLocally } from './pod-ask-answer'
import type { PodMessage, PodPromptMessage, PodPromptPick, PodWriteOutcome } from './pod-chat-model'

export type PodAnswerPhase = 'submitting' | 'unknown' | 'confirmed' | 'ended-unknown' | 'rejected'

export type PodLocalAnswer = {
  draft?: PodPromptPick
  phase: PodAnswerPhase
  error?: string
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
export type PodHostCardRead = {
  startedSeq: number
  messages: readonly PodMessage[]
  /**
   * Set on a read of a chat's waiting Bot items: `messages` is every item of that chat still
   * waiting on the owner, so an item it leaves out no longer waits. (A chat's transcript keeps its
   * answered cards, so it never needs this.)
   */
  allItems?: boolean
  itemsChatId?: string
}

export function podAnswerSubmitting(
  answers: PodLocalAnswers,
  prompt: PodPromptMessage,
  pick: PodPromptPick
): PodLocalAnswers {
  return new Map(answers).set(prompt.id, {
    phase: 'submitting',
    draft: pick,
    shown: podPromptAnsweredLocally(prompt, pick),
    settledSeq: null
  })
}

/** The host's reply to an answer: accepted confirms it, unknown leaves it in doubt, rejected makes it editable again. */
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
    next.set(promptId, { ...current, phase: 'rejected', error: outcome.message, settledSeq: seq })
  } else {
    next.set(promptId, {
      ...current,
      draft: outcome.status === 'accepted' ? undefined : current.draft,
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

/** A fresh read can reopen a waiting card or confirm an observed answer. An omitted item
 * closes without an answer because the waiting list cannot distinguish delivery from withdrawal. */
export function podReopenUnlanded(
  answers: PodLocalAnswers,
  read: PodHostCardRead
): { answers: PodLocalAnswers; reopened: string[] } {
  const reopened: string[] = []
  let next: Map<string, PodLocalAnswer> | undefined
  for (const message of read.messages) {
    const local = answers.get(message.id)
    if (
      (local?.phase === 'unknown' || local?.phase === 'ended-unknown') &&
      local.settledSeq !== null &&
      read.startedSeq > local.settledSeq
    ) {
      if (waiting(message)) {
        next ??= new Map(answers)
        reopened.push(message.id)
        next.set(message.id, {
          ...local,
          phase: 'rejected',
          // Also for a question that had dropped off the list (ended-unknown) and came back.
          error: chatJa.notAnswered
        })
      } else if ('state' in message && message.state === 'answered') {
        next ??= new Map(answers)
        next.set(message.id, { ...local, phase: 'confirmed', draft: undefined, shown: message })
      }
    }
  }
  if (read.allItems || read.itemsChatId !== undefined) {
    const listed = new Set(read.messages.map((message) => message.id))
    for (const [id, local] of answers) {
      if (
        local.phase === 'unknown' &&
        local.settledSeq !== null &&
        read.startedSeq > local.settledSeq &&
        local.shown.kind === 'item-ask' &&
        (read.allItems || local.shown.chatId === read.itemsChatId) &&
        !listed.has(id)
      ) {
        next ??= new Map(answers)
        next.set(id, {
          ...local,
          phase: 'ended-unknown',
          shown: { ...local.shown, state: 'ended-unknown', answered: {}, answeredText: undefined }
        })
      }
    }
  }
  return { answers: next ?? answers, reopened }
}

/** Local card snapshots, including item cards the host may stop listing during a write. */
export function podAnsweredHere(answers: PodLocalAnswers): ReadonlyMap<string, PodPromptMessage> {
  const shown = new Map<string, PodPromptMessage>()
  for (const [id, local] of answers) {
    if (local.phase !== 'rejected') {
      shown.set(
        id,
        local.phase === 'confirmed' || local.phase === 'ended-unknown'
          ? local.shown
          : { ...local.shown, state: 'pending' }
      )
    }
  }
  return shown
}

/** Only a refusal or a fresh pending card allows another answer. */
export function podAnswerBlocked(answers: PodLocalAnswers, promptId: string): boolean {
  const local = answers.get(promptId)
  return local !== undefined && local.phase !== 'rejected'
}
