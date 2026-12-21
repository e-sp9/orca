// The question and approval cards the chat draws from the journal's prompt items.
import type {
  AgentJournalApprovalItem,
  AgentJournalPromptOption,
  AgentJournalQuestionItem,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { isPlanApprovalSubject } from '../../../../src/shared/agent-session/requests/prompts/agent-session-approval-subject'
import {
  agentSessionPromptQuestions,
  legacyAgentSessionQuestionAnswers
} from '../../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskOption,
  PodPromptState
} from './pod-chat-model'

const RECOMMENDED_MARK = /\s*[(（]\s*(?:recommended|推奨)\s*[)）]\s*/i

function askOption(option: AgentJournalPromptOption): PodAskOption {
  return {
    id: option.id,
    label: option.label.replace(RECOMMENDED_MARK, ' ').trim(),
    description: option.description ?? null,
    recommended: RECOMMENDED_MARK.test(option.label),
    intent: 'neutral'
  }
}

function promptState(state: 'pending' | 'resolved' | 'cancelled'): PodPromptState {
  return state === 'resolved' ? 'answered' : state
}

export function askMessage(
  item: AgentJournalRenderItem,
  body: AgentJournalQuestionItem
): PodAskMessage {
  const questions = agentSessionPromptQuestions(body)
  const { answers, selectedOptionId: selected } = body.resolution
  const rows = (answers ?? (selected && legacyAgentSessionQuestionAnswers(body, selected))) || []
  const answered = Object.fromEntries(rows.map((row) => [row.questionId, row.optionIds]))
  const answeredText: Record<string, string> = {}
  const answeredAttachments: Record<string, readonly string[]> = {}
  for (const { questionId, other, attachments } of rows) {
    const input = questions.find((question) => question.id === questionId)?.freeTextInput
    if (other !== undefined && (input?.allowEmpty || other.trim())) {
      answeredText[questionId] = input?.allowEmpty ? other : other.trim()
    }
    if (attachments?.length) {
      answeredAttachments[questionId] = attachments
    }
  }
  return {
    kind: 'ask',
    id: item.itemId,
    itemId: item.itemId,
    revision: item.revision,
    questions: questions.map((question) => ({
      id: question.id,
      question: question.question,
      header: question.header ?? null,
      options: question.options.map(askOption),
      multiSelect: question.multiSelect,
      allowsFreeText: question.freeTextQuestionId !== undefined,
      ...(question.freeTextInput?.allowEmpty ? { allowEmpty: true } : {}),
      skippable: question.skippable === true
    })),
    state: promptState(body.resolution.state),
    answered,
    ...(Object.keys(answeredText).length > 0 ? { answeredText } : {}),
    ...(Object.keys(answeredAttachments).length ? { answeredAttachments } : {}),
    at: item.observedAt
  }
}

export function approvalMessage(
  item: AgentJournalRenderItem,
  body: AgentJournalApprovalItem
): PodApprovalMessage {
  const plan = isPlanApprovalSubject(body.subject) ? body.subject : null
  const detail = plan?.text ?? body.detail ?? null
  let recommendedGiven = false
  const options = body.options.map((option): PodAskOption => {
    const intent =
      option.intent === 'allow_once' || option.intent === 'allow_always'
        ? 'allow'
        : option.intent === 'reject_once' || option.intent === 'reject_always'
          ? 'deny'
          : 'neutral'
    const recommended = intent === 'allow' && option.intent === 'allow_once' && !recommendedGiven
    recommendedGiven ||= recommended
    return { ...askOption(option), intent, recommended }
  })
  return {
    kind: 'approval',
    id: item.itemId,
    itemId: item.itemId,
    revision: item.revision,
    title: body.displayName ?? body.title,
    toolName: body.toolName ?? null,
    ...(body.description && body.description !== plan?.text
      ? { description: body.description }
      : {}),
    detail,
    detailProse: plan !== null,
    options,
    declineTakesFeedback: body.declineFeedback === true,
    state: promptState(body.resolution.state),
    selectedOptionId: body.resolution.selectedOptionId,
    ...(body.resolution.feedback?.trim() ? { feedback: body.resolution.feedback.trim() } : {}),
    at: item.observedAt
  }
}
