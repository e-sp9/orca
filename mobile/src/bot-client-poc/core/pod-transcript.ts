import { podBotCard } from './pod-bot-card'
import { textAndVisuals } from './pod-transcript-visuals'
import { isGeneratedImageOperation } from '../../../../src/shared/native-chat/transcript/images/native-chat-generated-image'
import { podImageSource, podMediaTarget } from './pod-media'
import { compareAgentJournalItems } from '../../../../src/shared/agent-session/journal/agent-session-journal-position'
import type {
  AgentSessionLatestTurn,
  AgentSessionSubscribeEvent
} from '../../../../src/shared/agent-session/agent-session-wire'
import { latestTurnAfterStructuredAgentSessionBatch } from '../../../../src/shared/agent-session/view/structured-agent-session-live-turn'
import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { podBotWords, podPersonBlocks } from './pod-transcript-noise'
import { podReplyTurnRows } from './pod-reply-turns'
import { approvalMessage, askMessage } from './pod-transcript-prompts'
import type { PodMessage, PodTextMessage, PodTranscript } from './pod-chat-model'

export type PodTranscriptState = {
  chatId: string
  fence: number | null
  items: ReadonlyMap<string, AgentJournalRenderItem>
  /** The host's newest turn of the whole journal, whose record a long turn can leave off the page
   *  its rows are on; absent from older hosts. */
  latestTurn?: AgentSessionLatestTurn | null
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
        latestTurn: event.page.latestTurn,
        ended: false
      }
    case 'batch':
      return {
        ...state,
        fence: event.fence ?? state.fence,
        items: withItems(state.items, event.batch.items, event.batch.removedItemIds),
        latestTurn: latestTurnAfterStructuredAgentSessionBatch(state.latestTurn, event)
      }
    case 'end':
      return { ...state, ended: true }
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
  items: ReadonlyMap<string, AgentJournalRenderItem>,
  latestTurn?: AgentSessionLatestTurn | null
): Required<Pick<PodTranscript, 'messages' | 'replying' | 'replyTurns'>> {
  const rows: PodMessage[] = []
  const turns = podReplyTurnRows(latestTurn, items)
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
  const projected = projectPodMessages(state.items, state.latestTurn)
  return { chatId: state.chatId, fence: state.fence, ended: state.ended, ...projected }
}
