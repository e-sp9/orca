// Bot items' Needs you asks and host-side images over the official phone code: the typed item
// operations (`bots.items.owner.list` / `show` / `comment`), the official item card's open-ask rule
// (podOpenItemAsk), and the official chat-image reader (`agentSessionAttachment.read` / `files.readChatImage`).
import {
  BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY,
  BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY
} from '../../../../src/shared/bot-runtime-capabilities'
import { botItemGroupOf } from '../../../../src/shared/bots/bot-item-groups'
import {
  botItemCommentImages,
  isOpenBotItemStatus,
  type BotItem,
  type BotItemEvent
} from '../../../../src/shared/bots/bot-items'
import { commentOnBotItem, readBotItem, readBotItems } from '../../bots/items/bot-item-operations'
import { readHostChatImage } from '../../session/native-chat/visual/mobile-native-chat-image-preview'
import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodItemAskMessage, PodWriteOutcome } from '../core/pod-chat-model'
import { podItemAskMessage, podOpenItemAsk, type PodItemComment } from '../core/pod-item-ask'
import { podReadAgainIfSwitched, podRetryRead } from '../core/pod-read-recovery'

/** How a read repeats across a connection switch: the screen's signal, and the waits (tests pass zeros). */
export type PodReadRepeat = { signal?: AbortSignal; delaysMs?: readonly number[] }

/** Items whose newest page is read for the ask's own copy and images; the rest use the list's copy. */
export const RPC_POD_ITEM_DETAIL_READS = 5

const CHANGED = 'この項目は回答前に変わりました。もう一度確認してください'

function askImages(events: readonly BotItemEvent[], askId: string) {
  const event = events.find((each) => each.id === askId)
  return event ? botItemCommentImages(event.data).map(({ path, name }) => ({ path, name })) : []
}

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

/** The bot's items in Needs you with an open ask, oldest activity last. A list a connection switch
 *  interrupted is read again (the official reader keeps the transport's words as its message). */
export async function readPodItemAsks(
  client: RpcClient,
  botId: string,
  itemsChatId: string | null,
  now: number = Date.now(),
  repeat: PodReadRepeat = {}
): Promise<PodItemAskMessage[]> {
  const items = await readPodItems(client, botId, itemsChatId, repeat)
  const waiting = items.filter((item) => botItemGroupOf(item, null, now) === 'needs_you')
  // Sorts the filtered copy in place: Hermes (the app's engine) has no Array#toSorted.
  waiting.sort((a, b) => b.lastActivityAt - a.lastActivityAt)
  const asks = await Promise.all(
    waiting.map(async (item, index): Promise<PodItemAskMessage | null> => {
      if (index < RPC_POD_ITEM_DETAIL_READS && !repeat.signal?.aborted) {
        const fresh = await readBotItem(client, item.uid, { newest: true })
        if (fresh.kind === 'read') {
          const ask = podOpenItemAsk(fresh.value.item, fresh.value.events)
          return ask
            ? podItemAskMessage(fresh.value.item, ask, askImages(fresh.value.events, ask.askId))
            : null
        }
      }
      const ask = podOpenItemAsk(item, [])
      return ask ? podItemAskMessage(item, ask) : null
    })
  )
  return asks.filter((ask): ask is PodItemAskMessage => ask !== null)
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
  const fresh = await readBotItem(client, comment.item, { newest: true })
  if (fresh.kind === 'failed') {
    return {
      status: 'rejected',
      message: fresh.notFound ? CHANGED : 'ホストから項目を読めませんでした'
    }
  }
  if (!stillOpenOnSameAsk(fresh.value.item, fresh.value.events, comment.questionId)) {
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
      return { status: 'rejected', message: 'ホストに接続できないため送れませんでした' }
  }
}

/** A host image as a data URI, or null (older hosts, missing files, a dropped link, an abort). The
 *  official reader takes the caller's signal, so leaving the screen stops the read; it answers null
 *  for any failure, so a null whose read crossed a connection switch is read again. */
export async function readPodHostImage(
  client: RpcClient,
  path: string,
  workspaceId: string | null,
  signal: AbortSignal = new AbortController().signal,
  delaysMs?: readonly number[]
): Promise<string | null> {
  return podReadAgainIfSwitched(
    () => readHostChatImage({ client, worktreeId: workspaceId ?? '' }, path, signal),
    { missed: (uri) => uri === null, epoch: () => client.getGeneration?.(), signal, delaysMs }
  )
}
