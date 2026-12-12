// Turns a tap on an in-chat A/B/C card (or an approval card) into the exact fields the host's
// `agentSession.respondToQuestion` / `agentSession.respondToApproval` / `bots.items.owner.comment`
// take. Validation is the shared rule the desktop and the official phone use, so PodChat never sends
// an answer they'd refuse.
import {
  isValidAgentSessionQuestionAnswers,
  type AgentSessionQuestionAnswer
} from '../../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'
import type { AgentJournalQuestion } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskQuestion,
  PodItemAskMessage,
  PodMessage,
  PodPromptMessage,
  PodPromptPick
} from './pod-chat-model'
import { podItemAnswerComment, type PodItemComment } from './pod-item-ask'

/** The key an approval's single decision is picked under in `PodPromptPick.optionIds`. */
export const POD_APPROVAL_DECISION = 'decision'

export type PodAnswerRequest =
  | {
      method: 'agentSession.respondToQuestion'
      fields: { itemId: string; expectedRevision: number; answers: AgentSessionQuestionAnswer[] }
    }
  | {
      method: 'agentSession.respondToApproval'
      fields: { itemId: string; expectedRevision: number; optionId: string; feedback?: string }
    }
  | { method: 'bots.items.owner.comment'; fields: PodItemComment }

export type PodAnswerBuild =
  | { ok: true; request: PodAnswerRequest }
  | { ok: false; reason: 'not-pending' | 'invalid-pick' }

/** A, B, C … Z, then AA, AB …: the card's option keys. */
export function podChoiceKey(index: number): string {
  let rest = Math.max(0, Math.floor(index))
  let key = ''
  do {
    key = String.fromCharCode(65 + (rest % 26)) + key
    rest = Math.floor(rest / 26) - 1
  } while (rest >= 0)
  return key
}

/** One tap answers it: a single, single-select question with no required typed answer. */
export function podAskAnswersOnTap(prompt: PodAskMessage | PodItemAskMessage): boolean {
  const only = prompt.questions.length === 1 ? prompt.questions[0] : undefined
  return only !== undefined && !only.multiSelect && only.options.length > 0
}

/** The pick a one-tap card sends. */
export function podTapPick(prompt: PodPromptMessage, optionId: string): PodPromptPick {
  if (prompt.kind === 'approval') {
    return { optionIds: { [POD_APPROVAL_DECISION]: [optionId] } }
  }
  const only = prompt.questions[0]
  return { optionIds: only ? { [only.id]: [optionId] } : {} }
}

export function podAskTypedAnswer(question: PodAskQuestion, text = ''): string | undefined {
  if (!question.allowsFreeText) {
    return undefined
  }
  // An untouched Other field must leave offered choices available.
  if (question.allowEmpty && (question.options.length === 0 || text.length > 0)) {
    return text
  }
  return text.trim() ? text : undefined
}

export function podEditAskDraft(
  prompt: PodAskMessage | PodItemAskMessage,
  draft: PodPromptPick,
  question: PodAskQuestion,
  edit: { optionId: string } | { text: string }
): PodPromptPick {
  const current = draft.optionIds[question.id] ?? []
  const exclusive = prompt.kind === 'ask' && !question.multiSelect
  if ('text' in edit) {
    return {
      optionIds:
        exclusive && podAskTypedAnswer(question, edit.text) !== undefined
          ? { ...draft.optionIds, [question.id]: [] }
          : draft.optionIds,
      freeText: { ...draft.freeText, [question.id]: edit.text }
    }
  }
  const { optionId } = edit
  const next = current.includes(optionId)
    ? current.filter((id) => id !== optionId)
    : question.multiSelect
      ? [...current, optionId]
      : [optionId]
  return {
    optionIds: { ...draft.optionIds, [question.id]: next },
    freeText: exclusive && next.length ? { ...draft.freeText, [question.id]: '' } : draft.freeText
  }
}

export function podUnansweredRequired(
  prompt: PodAskMessage | PodItemAskMessage,
  pick: PodPromptPick
): number {
  return prompt.kind === 'ask'
    ? askAnswers(prompt, pick).filter(
        (answer, index) =>
          !prompt.questions[index]?.skippable &&
          !answer.optionIds.length &&
          answer.other === undefined
      ).length
    : 0
}

function journalQuestion(question: PodAskQuestion): AgentJournalQuestion {
  return {
    id: question.id,
    question: question.question,
    multiSelect: question.multiSelect,
    options: question.options.map((option) => ({ id: option.id, label: option.label })),
    ...(question.allowsFreeText ? { freeTextQuestionId: question.id } : {}),
    ...(question.allowEmpty ? { freeTextInput: { allowEmpty: true } } : {}),
    ...(question.skippable ? { skippable: true as const } : {})
  }
}

function askAnswers(prompt: PodAskMessage, pick: PodPromptPick): AgentSessionQuestionAnswer[] {
  return prompt.questions.map((question) => {
    const other = podAskTypedAnswer(question, pick.freeText?.[question.id])
    return {
      questionId: question.id,
      optionIds: [...(pick.optionIds[question.id] ?? [])],
      ...(other !== undefined ? { other } : {})
    }
  })
}

function approvalRequest(prompt: PodApprovalMessage, pick: PodPromptPick): PodAnswerBuild {
  const picked = pick.optionIds[POD_APPROVAL_DECISION] ?? []
  const option = picked.length === 1 ? prompt.options.find((each) => each.id === picked[0]) : null
  if (!option) {
    return { ok: false, reason: 'invalid-pick' }
  }
  const feedback = pick.feedback?.trim()
  return {
    ok: true,
    request: {
      method: 'agentSession.respondToApproval',
      fields: {
        itemId: prompt.itemId,
        expectedRevision: prompt.revision,
        optionId: option.id,
        // The host takes words only with the decline that carries them to the agent.
        ...(feedback && prompt.declineTakesFeedback && option.intent === 'deny'
          ? { feedback: pick.feedback }
          : {})
      }
    }
  }
}

export function podAnswerRequest(prompt: PodPromptMessage, pick: PodPromptPick): PodAnswerBuild {
  if (prompt.state !== 'pending') {
    return { ok: false, reason: 'not-pending' }
  }
  if (prompt.kind === 'approval') {
    return approvalRequest(prompt, pick)
  }
  if (prompt.kind === 'item-ask') {
    const built = podItemAnswerComment(prompt, pick)
    return built.ok
      ? { ok: true, request: { method: 'bots.items.owner.comment', fields: built.comment } }
      : built
  }
  const answers = askAnswers(prompt, pick)
  if (!isValidAgentSessionQuestionAnswers(prompt.questions.map(journalQuestion), answers)) {
    return { ok: false, reason: 'invalid-pick' }
  }
  return {
    ok: true,
    request: {
      method: 'agentSession.respondToQuestion',
      fields: { itemId: prompt.itemId, expectedRevision: prompt.revision, answers }
    }
  }
}

export function podPendingPrompts(messages: readonly PodMessage[]): PodPromptMessage[] {
  return messages.filter(
    (message): message is PodPromptMessage =>
      (message.kind === 'ask' || message.kind === 'approval' || message.kind === 'item-ask') &&
      message.state === 'pending'
  )
}

function typedAnswers(
  prompt: PodAskMessage | PodItemAskMessage,
  pick: PodPromptPick
): Record<string, string> | undefined {
  const typed: Record<string, string> = {}
  for (const [questionId, words] of Object.entries(pick.freeText ?? {})) {
    if (words.trim()) {
      typed[questionId] = words.trim()
    }
  }
  if (prompt.kind === 'ask') {
    for (const question of prompt.questions) {
      const other = podAskTypedAnswer(question, pick.freeText?.[question.id])
      if (question.allowEmpty && other !== undefined) {
        typed[question.id] = other
      }
    }
  }
  return Object.keys(typed).length > 0 ? typed : undefined
}

/** The card as answered, before the host's echo arrives, so a second tap can't send twice. */
export function podPromptAnsweredLocally(
  prompt: PodPromptMessage,
  pick: PodPromptPick
): PodPromptMessage {
  if (prompt.kind === 'approval') {
    const selectedOptionId = pick.optionIds[POD_APPROVAL_DECISION]?.[0] ?? null
    const option = prompt.options.find((each) => each.id === selectedOptionId)
    // Only the words the host was sent: those of a decline that carries them.
    const feedback =
      prompt.declineTakesFeedback && option?.intent === 'deny' ? pick.feedback?.trim() : undefined
    return { ...prompt, state: 'answered', selectedOptionId, ...(feedback ? { feedback } : {}) }
  }
  const answeredText = typedAnswers(prompt, pick)
  return {
    ...prompt,
    state: 'answered',
    answered: pick.optionIds,
    ...(answeredText ? { answeredText } : {})
  }
}
