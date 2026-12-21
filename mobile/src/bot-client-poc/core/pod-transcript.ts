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
import { NO_TURNS_SEEN, podReplyTurnRows, podTurnsSeen, type PodTurnsSeen } from './pod-reply-turns'
import { approvalMessage, askMessage } from './pod-transcript-prompts'
import type { PodMessage, PodTextMessage, PodTranscript } from './pod-chat-model'

export type PodTranscriptState = {
  chatId: string
  fence: number | null
  items: ReadonlyMap<string, AgentJournalRenderItem>
  /** The host's newest turn of the whole journal, whose record a long turn can leave off the page
   *  its rows are on; absent from older hosts. */
  latestTurn?: AgentSessionLatestTurn | null
  /** What the chat saw of its replies' turns since it opened, kept across re-reads and resets. */
  turnsSeen: PodTurnsSeen
  ended: boolean
}

/** `before` is the last chat opened: the same chat opening its stream again (after a failed read, or
 *  to settle an answer) keeps what it saw of its turns, and any other starts over. */
export function emptyPodTranscriptState(
  chatId: string,
  before?: PodTranscriptState | null
): PodTranscriptState {
  const turnsSeen = before?.chatId === chatId ? before.turnsSeen : NO_TURNS_SEEN
  return { chatId, fence: null, items: new Map(), turnsSeen, ended: false }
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

function withTurns(
  state: PodTranscriptState,
  fence: number | null,
  items: ReadonlyMap<string, AgentJournalRenderItem>,
  latestTurn: AgentSessionLatestTurn | null | undefined
): PodTranscriptState {
  const turnsSeen = podTurnsSeen(state.turnsSeen, items, latestTurn)
  return { ...state, fence, items, latestTurn, turnsSeen }
}

export function reducePodTranscript(
  state: PodTranscriptState,
  event: AgentSessionSubscribeEvent
): PodTranscriptState {
  switch (event.type) {
    case 'snapshot':
    case 'reset':
      return {
        ...withTurns(
          state,
          event.fence,
          withItems(new Map(), event.page.items, event.page.removedItemIds),
          event.page.latestTurn
        ),
        ended: false
      }
    case 'batch':
      return withTurns(
        state,
        event.fence ?? state.fence,
        withItems(state.items, event.batch.items, event.batch.removedItemIds),
        latestTurnAfterStructuredAgentSessionBatch(state.latestTurn, event)
      )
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
  latestTurn?: AgentSessionLatestTurn | null,
  turnsSeen?: PodTurnsSeen
): Required<Pick<PodTranscript, 'messages' | 'replying' | 'replyTurns'>> {
  const rows: PodMessage[] = []
  const turns = podReplyTurnRows(latestTurn, items, turnsSeen)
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
  const projected = projectPodMessages(state.items, state.latestTurn, state.turnsSeen)
  return { chatId: state.chatId, fence: state.fence, ended: state.ended, ...projected }
}
