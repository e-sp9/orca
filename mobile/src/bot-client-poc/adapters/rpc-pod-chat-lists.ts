import { podRead } from './pod-read-options'
// The bot list and a bot's chats over the official read operations. A read a connection switch
// interrupts goes again (as the official quick commands and capability probes do); writes never
// come here. A list that still fails rejects with a PodReadError worded for the list's failure card.
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import { botItemStaleDays } from '../../../../src/shared/bots/bot-item-groups'
import {
  orderBotChats,
  type BotChatTreeChat,
  type BotChatTreeWorker
} from '../../../../src/shared/bots/bot-chat-tree'
import { isBotGroupMemberSession } from '../../../../src/shared/bots/bot-group'
import * as z from 'zod'
import { salvagingArray } from '../../../../src/shared/validation/zod-salvage'
import { folderWorkspaceKey } from '../../../../src/shared/workspace/identity/workspace-scope'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { botAvatarRead, phoneBotSchema } from '../../bots/host-bots-operations'
import { botChatTreeRead } from '../../bots/use-phone-bot-chat-tree'
import { readHostMethodReply } from '../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podBotWithThreads } from '../core/pod-bot-activity'
import type { PodBotListReadOptions } from '../core/pod-chat-facade'
import type {
  PodBot,
  PodMessage,
  PodThread,
  PodThreadWorker,
  PodWorkerState
} from '../core/pod-chat-model'
import { POD_SWITCH_INTERRUPTED, PodReadError, podRetryRead } from '../core/pod-read-recovery'
import type { PodTranscriptState } from '../core/pod-transcript'
import { podShownPreview } from '../core/pod-transcript-noise'

/** Bots whose Home Chat is read for the list's preview line; the rest list without one. */
const RPC_POD_CHAT_PREVIEW_READS = 12
const TREE_READ_BATCH = 8

// The official list drops bots without a home before we can look up their chat workspace.
const listedBot = phoneBotSchema.extend({
  folderWorkspaceId: phoneBotSchema.shape.folderWorkspaceId.nullish()
})
const botsListRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod.bots.list',
    method: 'bots.list',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'bots',
      z.object({
        bots: salvagingArray(listedBot),
        botsEnabled: z.boolean(),
        hideBotCreatedWorkspaces: z.boolean(),
        needsYou: z.record(z.string(), z.number().int().nonnegative()).catch({})
      })
    )
  })
)

export function podBotFromListing(
  bot: z.output<typeof listedBot>,
  needsYou: Readonly<Record<string, number>>
): PodBot {
  return {
    id: bot.id,
    ...(!bot.shareViewer ? { offerAgent: bot.agent, acceptedOffers: bot.acceptedOffers } : {}),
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
    workspaceId: bot.folderWorkspaceId ? folderWorkspaceKey(bot.folderWorkspaceId) : null,
    createdAt: bot.createdAt ?? null
  }
}

export type SeenPodPreview = { text: string | null; lastActiveAt: number }

function podLastPreviewMessage(messages: readonly PodMessage[]) {
  let lastText: Extract<PodMessage, { kind: 'text' }> | undefined
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.kind === 'text') {
      if (message.role === 'assistant') {
        return message
      }
      lastText ??= message
    }
  }
  return lastText
}

export function rememberPodTranscriptPreview(
  seenPreviews: Map<string, SeenPodPreview>,
  chatId: string,
  messages: readonly PodMessage[],
  items: PodTranscriptState['items']
): void {
  const lastWords = podLastPreviewMessage(messages)
  let lastActiveAt = 0
  // Compare host timestamps from the same transcript as the preview, including turn settlement.
  for (const item of items.values()) {
    // A turn closed by crash recovery settles at `recoveredAt`, as the host's list reads it.
    lastActiveAt = Math.max(lastActiveAt, item.observedAt, item.recoveredAt ?? 0)
    if (item.body.kind === 'turn') {
      lastActiveAt = Math.max(lastActiveAt, item.body.completedAt ?? 0)
    }
  }
  seenPreviews.delete(chatId)
  seenPreviews.set(chatId, {
    text: lastWords ? botChatPreviewText(lastWords.text) || null : null,
    lastActiveAt
  })
  if (seenPreviews.size > 64) {
    const oldest = seenPreviews.keys().next()
    if (!oldest.done) {
      seenPreviews.delete(oldest.value)
    }
  }
}

/** A field the schema passes through untyped (`liveSessionId`, `homeOf`): kept only as a string. */
function wireString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

const WORKER_STATES: readonly PodWorkerState[] = [
  'running',
  'needs-you',
  'asking-bot',
  'unreachable',
  'done',
  'failed'
]
const WORKER_NOTES: readonly NonNullable<PodThreadWorker['note']>[] = [
  'handed-over',
  'from-closed-chat',
  'automation-terminal'
]

function workerState(value: unknown): PodWorkerState | null {
  return WORKER_STATES.find((state) => state === value) ?? null
}

/** One row of a chat's unsettled workers, read field by field: the schema passes fields it doesn't
 *  check through untyped, and a row missing what the screens need is left out (still counted). */
export function podWorkerFromWire(worker: BotChatTreeWorker): PodThreadWorker | null {
  const key = wireString(worker.key)
  const state = workerState(worker.state)
  const { startedAt } = worker
  if (!key || !state || !Number.isFinite(startedAt)) {
    return null
  }
  const agent = wireString(worker.agent)
  const dispatchId = wireString(worker.dispatchId)
  const note = WORKER_NOTES.find((each) => each === worker.note)
  return {
    key,
    title: wireString(worker.title)?.trim() ?? '',
    state,
    startedAt,
    ...(agent ? { agent } : {}),
    ...(dispatchId ? { dispatchId } : {}),
    ...(worker.idle === true ? { idle: true as const } : {}),
    ...(worker.waitsOnBackground === true ? { waitsOnBackground: true as const } : {}),
    ...(note ? { note } : {})
  }
}

/** A chat's unsettled workers and their total; nothing when it has none. A total above the rows
 *  read keeps the rows the host paged out, or that could not be read, counted. */
export function podThreadWorkersFromChat(
  chat: Pick<BotChatTreeChat, 'running' | 'runningTotal'>
): Pick<PodThread, 'running' | 'runningTotal'> {
  const rows = Array.isArray(chat.running) ? chat.running : []
  const running = rows.flatMap((row) => {
    const worker = podWorkerFromWire(row)
    return worker ? [worker] : []
  })
  const total = Number.isFinite(chat.runningTotal) ? Math.max(0, Math.floor(chat.runningTotal)) : 0
  const runningTotal = Math.max(total, rows.length, running.length)
  return runningTotal > 0 ? { running, runningTotal } : {}
}

export function podThreadFromChat(chat: BotChatTreeChat, seenPreview?: SeenPodPreview): PodThread {
  const liveSessionId = wireString(chat.liveSessionId)
  const homeOf = wireString(chat.homeOf)
  return {
    chatId: liveSessionId ?? chat.chatId,
    itemsChatId: chat.chatId,
    title: chat.title,
    // An ended Home (one a reset replaced) is history like any ended chat.
    home: chat.origin === 'home' && !chat.closed,
    live: chat.live,
    lastActiveAt: chat.lastActiveAt,
    // The host's line is the chat's last words as its agent read them: never Orca's own or the
    // bot's quiet marker.
    preview:
      seenPreview && seenPreview.lastActiveAt >= chat.lastActiveAt
        ? seenPreview.text
        : podShownPreview(chat.preview),
    closed: chat.closed,
    origin: chat.origin,
    ...(chat.tab === undefined ? {} : { tab: chat.tab }),
    ...(chat.closedAt === undefined ? {} : { closedAt: chat.closedAt }),
    ...(chat.run ? { run: { automationId: chat.run.automationId, runId: chat.run.runId } } : {}),
    ...(homeOf ? { homeOf } : {}),
    ...(isBotGroupMemberSession(chat.chatId) ? { groupRoom: true as const } : {}),
    ...podThreadWorkersFromChat(chat)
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
  listBots: (signal?: AbortSignal, options?: PodBotListReadOptions) => Promise<PodBot[]>
  listThreads: (botId: string, signal?: AbortSignal) => Promise<PodThread[]>
  readBotAvatar: (botId: string, signal?: AbortSignal) => Promise<string | null | undefined>
} {
  const retryRead = <T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> =>
    podRetryRead(read, { retryable: isLogicalClientCutoverError, signal, delaysMs })

  const listThreads = async (botId: string, signal?: AbortSignal): Promise<PodThread[]> => {
    if (signal?.aborted) {
      return []
    }
    const answer = readHostMethodReply(
      await retryRead(
        () =>
          podRead(client, signal, (options) => botChatTreeRead.request(client, { botId }, options)),
        signal
      ),
      botChatTreeRead.interpret
    )
    if (answer.kind !== 'answered') {
      throw new Error('チャット一覧を読めませんでした')
    }
    return orderBotChats(answer.value.chats).map((chat) =>
      podThreadFromChat(chat, seenPreviews?.get(chat.liveSessionId ?? chat.chatId))
    )
  }

  const listBots = async (
    signal?: AbortSignal,
    options?: PodBotListReadOptions
  ): Promise<PodBot[]> => {
    const reply = await retryRead(
      () => podRead(client, signal, (options) => botsListRead.request(client, undefined, options)),
      signal
    ).catch((error: unknown) => {
      throw listFailure(error)
    })
    if (signal?.aborted) {
      return []
    }
    const answer = readHostMethodReply(reply, botsListRead.interpret)
    if (answer.kind !== 'answered') {
      throw new PodReadError(
        answer.kind === 'unavailable' ? '接続先は Bot 一覧に対応していません' : null,
        answer.kind === 'failed' ? (answer.message ?? null) : null
      )
    }
    if (!answer.value.botsEnabled) {
      return []
    }
    const bots = answer.value.bots.map((bot) => podBotFromListing(bot, answer.value.needsYou))
    // Every tree supplies activity; only the first rows use its Home Chat for a preview.
    for (let start = 0; start < bots.length; start += TREE_READ_BATCH) {
      if (signal?.aborted || options?.canRead?.() === false) {
        break
      }
      await Promise.all(
        bots.slice(start, start + TREE_READ_BATCH).map(async (bot, offset) => {
          if (bot.id === options?.skipTreeBotId) {
            return
          }
          const threads = await listThreads(bot.id, signal).catch(() => null)
          if (!threads || signal?.aborted) {
            return
          }
          options?.onTree?.(bot.id, threads)
          bots[start + offset] = podBotWithThreads(
            bot,
            threads,
            start + offset < RPC_POD_CHAT_PREVIEW_READS
          )
        })
      )
    }
    return signal?.aborted ? [] : bots
  }

  // Undefined means the method is unavailable. A null PNG can be a temporary file read failure.
  const readBotAvatar = async (
    botId: string,
    signal?: AbortSignal
  ): Promise<string | null | undefined> => {
    const answer = readHostMethodReply(
      await retryRead(
        () =>
          podRead(client, signal, (options) => botAvatarRead.request(client, { botId }, options)),
        signal
      ),
      botAvatarRead.interpret
    )
    if (answer.kind === 'failed') {
      throw new Error(answer.message ?? 'アバターを読めませんでした')
    }
    if (answer.kind === 'unavailable') {
      return undefined
    }
    return answer.value.png ? `data:image/png;base64,${answer.value.png}` : null
  }

  return { listBots, listThreads, readBotAvatar }
}
