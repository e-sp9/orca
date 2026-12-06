// The bot list and a bot's chats over the official read operations. A read a connection switch
// interrupts goes again (as the official quick commands and capability probes do); writes never
// come here. A list that still fails rejects with a PodReadError worded for the list's failure card.
import { orderBotChats, type BotChatTreeChat } from '../../../../src/shared/bots/bot-chat-tree'
import { botsListRead, type PhoneBot } from '../../bots/host-bots-operations'
import { botChatTreeRead } from '../../bots/use-phone-bot-chat-tree'
import { readHostMethodReply } from '../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { POD_SWITCH_INTERRUPTED, PodReadError, podRetryRead } from '../core/pod-read-recovery'

/** Bots whose Home Chat is read for the list's preview line; the rest list without one. */
export const RPC_POD_CHAT_PREVIEW_READS = 12

export function podBotFromListing(
  bot: PhoneBot,
  needsYou: Readonly<Record<string, number>>
): PodBot {
  return {
    id: bot.id,
    name: bot.name,
    homeChatId: bot.chatSessionId ?? null,
    needsYou: needsYou[bot.id] ?? 0,
    working: false,
    paused: bot.paused,
    preview: null,
    lastActiveAt: bot.updatedAt ?? null,
    avatarColor: typeof bot.avatarColor === 'string' ? bot.avatarColor : null,
    workspaceId: bot.folderWorkspaceId,
    createdAt: bot.createdAt ?? null
  }
}

export function podThreadFromChat(chat: BotChatTreeChat): PodThread {
  return {
    chatId: chat.liveSessionId ?? chat.chatId,
    itemsChatId: chat.chatId,
    title: chat.title,
    home: chat.origin === 'home',
    live: chat.live,
    lastActiveAt: chat.lastActiveAt,
    preview: chat.preview ?? null,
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
  delaysMs?: readonly number[]
): {
  listBots: (signal?: AbortSignal) => Promise<PodBot[]>
  listThreads: (botId: string, signal?: AbortSignal) => Promise<PodThread[]>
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
    return orderBotChats(answer.value.chats).map(podThreadFromChat)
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
    // Fill each row's preview and activity from its Home Chat, a bounded number at a time.
    const previews = await Promise.all(
      bots
        .slice(0, RPC_POD_CHAT_PREVIEW_READS)
        .map((bot) => listThreads(bot.id, signal).catch(() => null))
    )
    return bots.map((bot, index) => {
      const threads = previews[index]
      if (!threads) {
        return bot
      }
      const home = threads.find((thread) => thread.home) ?? threads[0]
      return {
        ...bot,
        working: threads.some((thread) => thread.live === 'replying'),
        preview: home?.preview ?? bot.preview,
        lastActiveAt: Math.max(bot.lastActiveAt ?? 0, ...threads.map((t) => t.lastActiveAt)) || null
      }
    })
  }

  return { listBots, listThreads }
}
