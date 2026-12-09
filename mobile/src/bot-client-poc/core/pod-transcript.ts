// Folds the host's `agentSession.subscribe` stream (snapshot / batch / reset / end) into PodChat's
// bubbles and cards. Pure, so the streaming behaviour is unit-tested without a socket.
import type { AgentSessionSubscribeEvent } from '../../../../src/shared/agent-session/agent-session-wire'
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
import { parseNativeChatVisualDirectiveLine } from '../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskOption,
  PodMessage,
  PodPromptState,
  PodTranscript
} from './pod-chat-model'

export type PodTranscriptState = {
  chatId: string
  fence: number | null
  items: ReadonlyMap<string, AgentJournalRenderItem>
  ended: boolean
}

export function emptyPodTranscriptState(chatId: string): PodTranscriptState {
  return { chatId, fence: null, items: new Map(), ended: false }
}

function withItems(
  base: ReadonlyMap<string, AgentJournalRenderItem>,
  items: readonly AgentJournalRenderItem[],
  removed: readonly string[]
): Map<string, AgentJournalRenderItem> {
  const next = new Map(base)
  for (const item of items) {
    const prior = next.get(item.itemId)
    // A late frame never rolls a row back to an older revision.
    if (!prior || prior.revision <= item.revision) {
      next.set(item.itemId, item)
    }
  }
  for (const id of removed) {
    next.delete(id)
  }
  return next
}

export function isPodTranscriptSnapshot(event: AgentSessionSubscribeEvent): boolean {
  return event.type === 'snapshot' || event.type === 'reset'
}

export function reducePodTranscript(
  state: PodTranscriptState,
  event: AgentSessionSubscribeEvent
): PodTranscriptState {
  switch (event.type) {
    case 'snapshot':
    case 'reset':
      // Both hand over a whole page: what was held before it no longer counts.
      return {
        ...state,
        fence: event.fence,
        items: withItems(new Map(), event.page.items, event.page.removedItemIds),
        ended: false
      }
    case 'batch':
      return {
        ...state,
        fence: event.fence ?? state.fence,
        items: withItems(state.items, event.batch.items, event.batch.removedItemIds)
      }
    case 'end':
      return { ...state, ended: true }
  }
}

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

function askMessage(item: AgentJournalRenderItem, body: AgentJournalQuestionItem): PodAskMessage {
  const questions = agentSessionPromptQuestions(body)
  const answered: Record<string, readonly string[]> = {}
  const answeredText: Record<string, string> = {}
  const answeredAttachments: Record<string, readonly string[]> = {}
  const { answers, selectedOptionId } = body.resolution
  const historyAnswers =
    answers ?? (selectedOptionId ? legacyAgentSessionQuestionAnswers(body, selectedOptionId) : null)
  for (const answer of historyAnswers ?? []) {
    answered[answer.questionId] = answer.optionIds
    if (answer.other?.trim()) {
      answeredText[answer.questionId] = answer.other.trim()
    }
    if (answer.attachments?.length) {
      answeredAttachments[answer.questionId] = answer.attachments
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
      skippable: question.skippable === true
    })),
    state: promptState(body.resolution.state),
    answered,
    ...(Object.keys(answeredText).length > 0 ? { answeredText } : {}),
    ...(Object.keys(answeredAttachments).length ? { answeredAttachments } : {}),
    at: item.observedAt
  }
}

function approvalMessage(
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

/** Text rows with their `::orca-visual{…}` lines lifted out into document cards. */
function textAndVisuals(
  item: AgentJournalRenderItem,
  role: 'user' | 'assistant',
  blockIndex: number,
  text: string
): PodMessage[] {
  const out: PodMessage[] = []
  const kept: string[] = []
  const lines = text.split('\n')
  let visualIndex = 0
  for (const line of lines) {
    const visual = role === 'assistant' ? parseNativeChatVisualDirectiveLine(line) : null
    if (visual) {
      out.push({
        kind: 'visual',
        id: `${item.itemId}:${blockIndex}:visual:${visualIndex}`,
        file: visual.file,
        title: visual.title,
        at: item.observedAt
      })
      visualIndex += 1
    } else {
      kept.push(line)
    }
  }
  const rawBody = kept.join('\n')
  let body = rawBody.trim()
  if (!body) {
    return out
  }
  if (role === 'assistant') {
    const markdown = rawBody.replace(/^(?:[^\S\r\n]*[\r\n])+/, '')
    if (/^(?: {4}| *\t)/.test(markdown)) {
      body = markdown.trimEnd()
    }
  }
  return [
    {
      kind: 'text',
      id: `${item.itemId}:${blockIndex}`,
      role,
      text: body,
      at: item.observedAt,
      streaming: false
    },
    ...out
  ]
}

function orderedItems(
  items: ReadonlyMap<string, AgentJournalRenderItem>
): AgentJournalRenderItem[] {
  return [...items.values()].sort(
    (a, b) =>
      a.sequence - b.sequence ||
      (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0) ||
      a.itemId.localeCompare(b.itemId)
  )
}

export function projectPodMessages(items: ReadonlyMap<string, AgentJournalRenderItem>): {
  messages: PodMessage[]
  replying: boolean
} {
  const messages: PodMessage[] = []
  let replying = false
  for (const item of orderedItems(items)) {
    // Subagent rows belong to their own panes; the chat shows the bot's own voice.
    if (item.agentId !== undefined) {
      continue
    }
    const body = item.body
    switch (body.kind) {
      case 'message': {
        if (body.role !== 'user' && body.role !== 'assistant') {
          break
        }
        const role = body.role
        body.blocks.forEach((block, blockIndex) => {
          if (block.type === 'text') {
            messages.push(...textAndVisuals(item, role, blockIndex, block.text))
          } else if (block.type === 'image-ref') {
            messages.push({
              kind: 'image',
              id: `${item.itemId}:${blockIndex}`,
              role,
              path: block.path ?? null,
              previewUri: block.url ?? null,
              at: item.observedAt
            })
          }
        })
        break
      }
      case 'question':
        messages.push(askMessage(item, body))
        break
      case 'approval':
        messages.push(approvalMessage(item, body))
        break
      case 'turn':
        replying = body.state === 'running'
        break
      default:
        break
    }
  }
  if (replying) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]
      if (message?.kind === 'text' && message.role === 'assistant') {
        messages[index] = { ...message, streaming: true }
        break
      }
      if (message?.kind === 'text' && message.role === 'user') {
        break
      }
    }
  }
  return { messages, replying }
}

export function podTranscriptView(state: PodTranscriptState): PodTranscript {
  const { messages, replying } = projectPodMessages(state.items)
  return { chatId: state.chatId, fence: state.fence, messages, replying, ended: state.ended }
}
