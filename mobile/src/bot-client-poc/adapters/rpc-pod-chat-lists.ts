// The bot list and a bot's chats over the official read operations. A read a connection switch
// interrupts goes again (as the official quick commands and capability probes do); writes never
// come here. A list that still fails rejects with a PodReadError worded for the list's failure card.
import { botItemStaleDays } from '../../../../src/shared/bots/bot-item-groups'
import { orderBotChats, type BotChatTreeChat } from '../../../../src/shared/bots/bot-chat-tree'
import { botAvatarRead, botsListRead, type PhoneBot } from '../../bots/host-bots-operations'
import { botChatTreeRead } from '../../bots/use-phone-bot-chat-tree'
import { readHostMethodReply } from '../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { POD_SWITCH_INTERRUPTED, PodReadError, podRetryRead } from '../core/pod-read-recovery'
import { podShownPreview } from '../core/pod-transcript-noise'

/** Bots whose Home Chat is read for the list's preview line; the rest list without one. */
const RPC_POD_CHAT_PREVIEW_READS = 12
const TREE_READ_BATCH = 8

export function podBotFromListing(
  bot: PhoneBot,
  needsYou: Readonly<Record<string, number>>
): PodBot {
  return {
    id: bot.id,
    name: bot.name,
    homeChatId: bot.chatSessionId ?? null,
    needsYou: needsYou[bot.id] ?? 0,
    working: null,
    itemStaleDays: botItemStaleDays(bot.itemsStale),
    paused: bot.paused,
    preview: null,
    lastActiveAt: bot.updatedAt ?? null,
    avatarColor: typeof bot.avatarColor === 'string' ? bot.avatarColor : null,
    avatar: bot.avatar,
    workspaceId: bot.folderWorkspaceId,
    createdAt: bot.createdAt ?? null
  }
}

export type SeenPodPreview = { text: string | null; lastActiveAt: number }

export function podThreadFromChat(chat: BotChatTreeChat, seenPreview?: SeenPodPreview): PodThread {
  return {
    chatId: chat.liveSessionId ?? chat.chatId,
    itemsChatId: chat.chatId,
    title: chat.title,
    home: chat.origin === 'home',
    live: chat.live,
    lastActiveAt: chat.lastActiveAt,
    // The host's line is the chat's last words as its agent read them: never Orca's own or the
    // bot's quiet marker.
    preview:
      seenPreview && seenPreview.lastActiveAt >= chat.lastActiveAt
        ? seenPreview.text
        : podShownPreview(chat.preview),
    closed: chat.closed
  }
}

function listFailure(error: unknown): PodReadError {
  const detail = error instanceof Error && error.message.length > 0 ? error.message : null
  return new PodReadError(
    isLogicalClientCutoverError(error) ? POD_SWITCH_INTERRUPTED : null,
    detail
  )
}

export function createRpcPodChatLists(
  client: RpcClient,
  /** The waits before a read interrupted by a connection switch goes again (tests pass zeros). */
  delaysMs?: readonly number[],
  seenPreviews?: ReadonlyMap<string, SeenPodPreview>
): {
  listBots: (signal?: AbortSignal) => Promise<PodBot[]>
  listThreads: (botId: string, signal?: AbortSignal) => Promise<PodThread[]>
  readBotAvatar: (botId: string, signal?: AbortSignal) => Promise<string | null>
} {
  const retryRead = <T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> =>
    podRetryRead(read, { retryable: isLogicalClientCutoverError, signal, delaysMs })

  const listThreads = async (botId: string, signal?: AbortSignal): Promise<PodThread[]> => {
    if (signal?.aborted) {
      return []
    }
    const answer = readHostMethodReply(
      await retryRead(() => botChatTreeRead.request(client, { botId }), signal),
      botChatTreeRead.interpret
    )
    if (answer.kind !== 'answered') {
      throw new Error('チャット一覧を読めませんでした')
    }
    return orderBotChats(answer.value.chats).map((chat) =>
      podThreadFromChat(chat, seenPreviews?.get(chat.liveSessionId ?? chat.chatId))
    )
  }

  const listBots = async (signal?: AbortSignal): Promise<PodBot[]> => {
    const reply = await retryRead(() => botsListRead.request(client), signal).catch(
      (error: unknown) => {
        throw listFailure(error)
      }
    )
    if (signal?.aborted) {
      return []
    }
    const answer = readHostMethodReply(reply, botsListRead.interpret)
    if (answer.kind !== 'answered') {
      throw new PodReadError(
        answer.kind === 'unavailable' ? '接続先の Orca が Bot 一覧に対応していません' : null,
        answer.kind === 'failed' ? (answer.message ?? null) : null
      )
    }
    const bots = answer.value.bots.map((bot) => podBotFromListing(bot, answer.value.needsYou))
    // Every tree supplies activity; only the first rows use its Home Chat for a preview.
    for (let start = 0; start < bots.length && !signal?.aborted; start += TREE_READ_BATCH) {
      await Promise.all(
        bots.slice(start, start + TREE_READ_BATCH).map(async (bot, offset) => {
          const threads = await listThreads(bot.id, signal).catch(() => null)
          if (!threads || signal?.aborted) {
            return
          }
          const home =
            start + offset < RPC_POD_CHAT_PREVIEW_READS
              ? (threads.find((thread) => thread.home) ?? threads[0])
              : undefined
          bots[start + offset] = {
            ...bot,
            chatCount: threads.length,
            working: threads.some((thread) => thread.live === 'replying'),
            preview: home?.preview ?? bot.preview,
            lastActiveAt:
              threads.reduce(
                (last, thread) => Math.max(last, thread.lastActiveAt),
                bot.lastActiveAt ?? 0
              ) || null
          }
        })
      )
    }
    return signal?.aborted ? [] : bots
  }

  // The official `bots.avatar.read`: the bot's current upload as PNG base64. A host from before
  // phone pictures, or a bot with none, answers no picture; a failed read rejects to go again later.
  const readBotAvatar = async (botId: string, signal?: AbortSignal): Promise<string | null> => {
    const answer = readHostMethodReply(
      await retryRead(() => botAvatarRead.request(client, { botId }), signal),
      botAvatarRead.interpret
    )
    if (answer.kind === 'failed') {
      throw new Error(answer.message ?? 'アバターを読めませんでした')
    }
    return answer.kind === 'answered' && answer.value.png
      ? `data:image/png;base64,${answer.value.png}`
      : null
  }

  return { listBots, listThreads, readBotAvatar }
}
