import { podBotCard } from './pod-bot-card'
import { textAndVisuals } from './pod-transcript-visuals'
import { isGeneratedImageOperation } from '../../../../src/shared/native-chat/transcript/images/native-chat-generated-image'
import { podImageSource, podMediaTarget } from './pod-media'
import { compareAgentJournalItems } from '../../../../src/shared/agent-session/journal/agent-session-journal-position'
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
import { podBotWords, podPersonBlocks } from './pod-transcript-noise'
import { podReplyTurnRows } from './pod-reply-turns'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskOption,
  PodMessage,
  PodPromptState,
  PodTextMessage,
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

// Batches replace journal items, including equal-revision corrections. Reuse only the same object.
const byItem = new WeakMap<AgentJournalRenderItem, PodMessage[]>()
const settled = new WeakMap<PodTextMessage, PodTextMessage | null>()
const streaming = new WeakMap<PodTextMessage, PodTextMessage | null>()

function itemRows(item: AgentJournalRenderItem): PodMessage[] {
  const cached = byItem.get(item)
  if (cached) {
    return cached
  }
  const body = item.body
  const card = podBotCard(body)
  const rows: PodMessage[] = card
    ? [{ kind: 'bot-card', id: item.itemId, at: item.observedAt, ...card }]
    : []
  switch (body.kind) {
    case 'message': {
      const generated = body.blocks.some(isGeneratedImageOperation)
      if (body.role !== 'user' && body.role !== 'assistant' && !generated) {
        break
      }
      const role = body.role === 'user' ? 'user' : 'assistant'
      const shown = role === 'user' ? podPersonBlocks(body) : body.blocks
      shown.forEach((block, blockIndex) => {
        if (block === null) {
          return
        }
        if (block.type === 'text' && role === body.role && !isGeneratedImageOperation(block)) {
          rows.push(...textAndVisuals(item, role, blockIndex, block.text))
        } else if (block.type === 'image-ref') {
          const media = podMediaTarget(block.path || block.url || '')
          if (media?.kind === 'html') {
            rows.push({
              kind: 'visual',
              id: `${item.itemId}:${blockIndex}`,
              at: item.observedAt,
              file: media.label,
              title: block.alt ?? null,
              source: { kind: 'file', path: media.path }
            })
            return
          }
          rows.push({
            kind: 'image',
            id: `${item.itemId}:${blockIndex}`,
            role,
            ...podImageSource(block.path, block.url),
            at: item.observedAt
          })
        }
      })
      break
    }
    case 'question':
      rows.push(askMessage(item, body))
      break
    case 'approval':
      rows.push(approvalMessage(item, body))
      break
    default:
      break
  }
  byItem.set(item, rows)
  return rows
}

function botReply(row: PodTextMessage, writing: boolean): PodTextMessage | null {
  const cache = writing ? streaming : settled
  const cached = cache.get(row)
  if (cached !== undefined) {
    return cached
  }
  const words = podBotWords(row.text, writing)
  const message =
    words === null
      ? null
      : words === row.text && !writing
        ? row
        : { ...row, text: words, streaming: writing }
  cache.set(row, message)
  return message
}

export function projectPodMessages(
  items: ReadonlyMap<string, AgentJournalRenderItem>
): Required<Pick<PodTranscript, 'messages' | 'replying' | 'replyTurns'>> {
  const rows: PodMessage[] = []
  const turns = podReplyTurnRows()
  const newestFirst = [...items.values()].sort(
    (a, b) => compareAgentJournalItems(b, a) || b.itemId.localeCompare(a.itemId)
  )
  const lastTurn = newestFirst.find(
    (item) => item.agentId === undefined && item.body.kind === 'turn'
  )
  const runningTurn =
    lastTurn?.body.kind === 'turn' && lastTurn.body.state === 'running' ? lastTurn : null
  let writing = -1
  let legacyWriting = -1
  for (let i = newestFirst.length - 1; i >= 0; i -= 1) {
    const item = newestFirst[i]
    if (item.agentId !== undefined) {
      continue
    }
    turns.item(item)
    if (item.body.kind === 'message' && item.body.role === 'user') {
      legacyWriting = -1
    }
    for (const row of itemRows(item)) {
      turns.row(item, row, rows.length)
      if (runningTurn && row.kind === 'text' && row.role === 'assistant') {
        const scope = item.turnScope
        if (scope?.kind === 'turn' && scope.turnItemId === runningTurn.itemId) {
          writing = rows.length
        } else if ((!scope || scope.kind === 'unknown') && item.sequence >= runningTurn.sequence) {
          legacyWriting = rows.length
        }
      }
      rows.push(row)
    }
  }
  const active = writing === -1 ? legacyWriting : writing
  const shown = rows.map((row, index) =>
    row.kind === 'text' && row.role === 'assistant' ? botReply(row, index === active) : row
  )
  return {
    messages: shown.filter((message): message is PodMessage => message !== null),
    replying: runningTurn !== null,
    replyTurns: turns.turns(shown, runningTurn?.itemId ?? null)
  }
}

export function podTranscriptView(state: PodTranscriptState): PodTranscript {
  const projected = projectPodMessages(state.items)
  return { chatId: state.chatId, fence: state.fence, ended: state.ended, ...projected }
}
