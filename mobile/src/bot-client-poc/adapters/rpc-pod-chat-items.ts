import { chatJa } from '../locales/pod-chat-ja'
import { mergeBotItemEvents } from '../../../../src/shared/bots/bot-item-merge'
import { mapWithConcurrency } from '../../../../src/shared/concurrency/map-with-concurrency'
import { podItemActivity, type PodItemActivity } from './pod-item-media'
import {
  BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY
} from '../../../../src/shared/bot-runtime-capabilities'
import { botItemGroupOf } from '../../../../src/shared/bots/bot-item-groups'
import {
  isOpenBotItemStatus,
  type BotItem,
  type BotItemEvent
} from '../../../../src/shared/bots/bot-items'
import { commentOnBotItem, readBotItem, readBotItems } from '../../bots/items/bot-item-operations'

import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodMessage, PodItemAskMessage, PodWriteOutcome } from '../core/pod-chat-model'
import { podItemAskMessage, podOpenItemAsk, type PodItemComment } from '../core/pod-item-ask'
import { podRetryRead } from '../core/pod-read-recovery'

/** How a read repeats across a connection switch: the screen's signal, and the waits (tests pass zeros). */
export type PodReadRepeat = { signal?: AbortSignal; delaysMs?: readonly number[] }

/** Bound concurrent detail reads, including when more than five asks are pending. */
export const RPC_POD_ITEM_DETAIL_READS = 5

const CHANGED = 'この項目は回答前に変わりました。もう一度確認してください'

async function readPodItems(
  client: RpcClient,
  botId: string,
  itemsChatId: string | null,
  repeat: PodReadRepeat
): Promise<BotItem[]> {
  const listed = await podRetryRead(
    async () => {
      const read = await readBotItems(client, botId, {
        chatIds: itemsChatId ? [itemsChatId] : null
      })
      if (read.kind !== 'read') {
        throw new Error(read.message || 'Bot の項目を読めませんでした')
      }
      return read.value
    },
    { retryable: isLogicalClientCutoverError, ...repeat }
  )
  return repeat.signal?.aborted ? [] : listed.items
}

export async function readPodNeedsYouByChat(
  client: RpcClient,
  botId: string,
  staleDays: number | null,
  now: number,
  repeat: PodReadRepeat
): Promise<ReadonlyMap<string, number>> {
  const counts = new Map<string, number>()
  for (const item of await readPodItems(client, botId, null, repeat)) {
    if (botItemGroupOf(item, staleDays, now) === 'needs_you') {
      counts.set(item.chat.id, (counts.get(item.chat.id) ?? 0) + 1)
    }
  }
  return counts
}

async function readActivity(client: RpcClient, uid: string, signal?: AbortSignal) {
  const fresh = await readBotItem(client, uid, { newest: true })
  if (fresh.kind === 'failed' || fresh.value.item.uid !== uid) {
    return fresh
  }
  const { item } = fresh.value
  let { events, earlierCursor } = fresh.value
  const question = item.waitingAsk ?? item.question?.eventId
  const seen = new Set<string>()
  while (
    question &&
    earlierCursor &&
    !seen.has(earlierCursor) &&
    !signal?.aborted &&
    !events.some((event) => event.id === question)
  ) {
    seen.add(earlierCursor)
    const earlier = await readBotItem(client, uid, { newest: true, before: earlierCursor })
    if (
      earlier.kind !== 'read' ||
      earlier.value.item.uid !== uid ||
      earlier.value.item.version !== item.version
    ) {
      break
    }
    events = mergeBotItemEvents(earlier.value.events, events)
    earlierCursor = earlier.value.earlierCursor
  }
  return { ...fresh, value: { ...fresh.value, events } }
}

const RECENT_MEDIA_ITEMS = 20
const MEDIA_CACHE_LIMIT = 128

function waiting(item: BotItem, now: number) {
  const group = botItemGroupOf(item, null, now)
  return group === 'needs_you' || (group !== 'closed' && group !== 'snoozed' && !!item.waitingAsk)
}

async function readWaiting(
  client: RpcClient,
  item: BotItem,
  now: number,
  signal?: AbortSignal
): Promise<PodItemActivity> {
  if (!signal?.aborted) {
    const fresh = await readActivity(client, item.uid, signal)
    if (
      fresh.kind === 'read' &&
      fresh.value.item.uid === item.uid &&
      fresh.value.item.chat.id === item.chat.id
    ) {
      return podItemActivity(fresh.value.item, fresh.value.events, waiting(fresh.value.item, now))
    }
  }
  const ask = podOpenItemAsk(item, [])
  return { ask: ask ? podItemAskMessage(item, ask) : null, media: [] }
}

function recentMediaReader(client: RpcClient) {
  // Cache in-flight reads too: the next transcript refresh may arrive before a relay reply.
  const cache = new Map<string, Promise<PodMessage[]>>()
  return (item: BotItem, signal?: AbortSignal): Promise<PodMessage[]> => {
    if (signal?.aborted) {
      return Promise.resolve([])
    }
    const key = JSON.stringify([item.chat.id, item.uid, item.version])
    const saved = cache.get(key)
    if (saved) {
      cache.delete(key)
      cache.set(key, saved)
      return saved
    }
    const read = readBotItem(client, item.uid, { newest: true })
      .then((fresh) => {
        if (
          fresh.kind !== 'read' ||
          fresh.value.item.uid !== item.uid ||
          fresh.value.item.chat.id !== item.chat.id ||
          fresh.value.item.version !== item.version
        ) {
          cache.delete(key)
          return []
        }
        return podItemActivity(fresh.value.item, fresh.value.events, false).media
      })
      .catch(() => {
        cache.delete(key)
        return []
      })
    cache.set(key, read)
    if (cache.size > MEDIA_CACHE_LIMIT) {
      cache.delete(cache.keys().next().value!)
    }
    return read
  }
}

export function createPodItemReader(client: RpcClient, delaysMs?: readonly number[]) {
  const readMedia = recentMediaReader(client)
  return async (
    botId: string,
    itemsChatId: string | null,
    signal?: AbortSignal,
    onMedia?: (messages: PodMessage[]) => void
  ): Promise<PodItemAskMessage[]> => {
    const items = await readPodItems(client, botId, itemsChatId, { signal, delaysMs })
    const now = Date.now()
    const scoped = items.filter((item) => !itemsChatId || item.chat.id === itemsChatId)
    scoped.sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    const rows = await mapWithConcurrency(
      scoped.filter((item) => waiting(item, now)),
      RPC_POD_ITEM_DETAIL_READS,
      (item) => readWaiting(client, item, now, signal)
    )
    if (onMedia && !signal?.aborted) {
      const recent = scoped.filter((item) => !waiting(item, now)).slice(0, RECENT_MEDIA_ITEMS)
      void mapWithConcurrency(recent, RPC_POD_ITEM_DETAIL_READS, (item) =>
        readMedia(item, signal)
      ).then((media) => {
        if (!signal?.aborted) {
          onMedia([...rows.flatMap((row) => row.media), ...media.flat()])
        }
      })
    }
    return rows.flatMap((row) => row.ask ?? [])
  }
}

function stillOpenOnSameAsk(
  item: BotItem,
  events: readonly BotItemEvent[],
  askId: string
): boolean {
  return isOpenBotItemStatus(item.status) && podOpenItemAsk(item, events)?.askId === askId
}

/**
 * Posts the answer as the official Needs you row does: re-read the item first (older hosts don't
 * refuse a closed or replaced ask), then comment naming the ask. Each optional field goes only to a
 * host advertising it.
 */
export async function answerPodItemAsk(
  client: RpcClient,
  comment: PodItemComment,
  capabilities: readonly string[]
): Promise<PodWriteOutcome> {
  const fresh = await readActivity(client, comment.item)
  if (fresh.kind === 'failed') {
    return {
      status: 'rejected',
      message: fresh.notFound ? CHANGED : 'ホストから項目を読めませんでした'
    }
  }
  if (
    fresh.value.item.uid !== comment.item ||
    !stillOpenOnSameAsk(fresh.value.item, fresh.value.events, comment.questionId)
  ) {
    return { status: 'rejected', message: CHANGED }
  }
  const can = (capability: string) => capabilities.includes(capability)
  const outcome = await commentOnBotItem(client, comment.item, comment.text, {
    ...(can(BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY)
      ? { questionId: comment.questionId }
      : {}),
    ...(can(BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY)
      ? { requestId: comment.requestId }
      : {}),
    ...(can(BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY) && comment.skipped.length > 0
      ? { skipped: comment.skipped }
      : {})
  })
  switch (outcome.kind) {
    case 'done':
      return { status: 'accepted' }
    case 'unknown':
      return { status: 'unknown' }
    case 'refused':
      return {
        status: 'rejected',
        message: outcome.code === 'item_changed' ? outcome.message || CHANGED : outcome.message
      }
    case 'not-sent':
      return { status: 'rejected', message: chatJa.disconnected }
  }
}
