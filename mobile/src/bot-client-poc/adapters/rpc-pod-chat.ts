// PodChat over the official phone transport. Every call goes through an operation or helper the
// official app already uses (typed RPC operations, the structured-session mutation envelope, the
// attachment uploader, the visual reader), so Direct / Relay, E2EE and reconnect stay upstream's.
import { orderBotChats, type BotChatTreeChat } from '../../../../src/shared/bots/bot-chat-tree'
import { structuredAgentSessionHolderId } from '../../../../src/shared/agent-session/view/structured-agent-session-holder'
import { botsListRead, type PhoneBot } from '../../bots/host-bots-operations'
import { botSessionStart } from '../../bots/bot-sheet-operations'
import { botChatTreeRead } from '../../bots/use-phone-bot-chat-tree'
import { readHostMethodReply } from '../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import { uploadMobileAgentSessionAttachment } from '../../files/attachments/mobile-agent-session-attachment-upload'
import {
  agentSessionReadFailureText,
  callAgentSession,
  requestStructuredAgentSessionMutation
} from '../../session/native-chat/agent-session/mobile-structured-agent-session-rpc'
import { sendMobileStructuredAgentSessionMessage } from '../../session/native-chat/agent-session/mobile-structured-agent-session-send'
import { subscribeTranscriptAfterHold } from '../../session/native-chat/agent-session/mobile-structured-transcript-subscription'
import { structuredSessionOperationId } from '../../session/native-chat/agent-session/structured-session-operation-id'
import { readMobileNativeChatVisual } from '../../session/native-chat/visual/mobile-native-chat-visual-read'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podAnswerRequest } from '../core/pod-ask-answer'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodBot,
  PodConnectionPath,
  PodHostLink,
  PodThread,
  PodWriteOutcome
} from '../core/pod-chat-model'
import { answerPodItemAsk, readPodHostImage, readPodItemAsks } from './rpc-pod-chat-items'
import {
  emptyPodTranscriptState,
  isPodTranscriptSnapshot,
  podTranscriptView,
  reducePodTranscript,
  type PodTranscriptState
} from '../core/pod-transcript'

/** Bots whose Home Chat is read for the list's preview line; the rest list without one. */
export const RPC_POD_CHAT_PREVIEW_READS = 12

export function podHostState(state: ConnectionState): PodHostLink['state'] {
  switch (state) {
    case 'connected':
      return 'connected'
    case 'connecting':
    case 'handshaking':
    case 'reconnecting':
      return 'connecting'
    case 'disconnected':
    case 'auth-failed':
      return 'disconnected'
  }
}

export function podConnectionPath(client: Pick<RpcClient, 'getActivePath'>): PodConnectionPath {
  const path = client.getActivePath?.()
  return path === 'relay' ? 'relay' : path === 'lan' || path === 'tailscale' ? 'direct' : 'unknown'
}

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

function writeOutcome(
  result: Awaited<ReturnType<typeof requestStructuredAgentSessionMutation>>
): PodWriteOutcome {
  switch (result.status) {
    case 'accepted':
      return { status: 'accepted' }
    case 'refused':
    case 'failed':
      return { status: 'rejected', message: result.message }
    case 'unknown':
      return { status: 'unknown' }
  }
}

const NOT_OPEN: PodWriteOutcome = {
  status: 'rejected',
  message: '会話の読み込みが終わってから送信してください'
}

export function createRpcPodChat(deps: {
  client: RpcClient
  host: { id: string; name: string }
  /** The host's runtime capabilities (`useHostStatusGates`), read at each write. */
  capabilities?: () => readonly string[]
}): PodChatFacade {
  const { client, host } = deps
  const capabilities = deps.capabilities ?? (() => [])
  // The latest state of each open chat: writes need its runtime fence.
  const open = new Map<string, PodTranscriptState>()

  const readThreads = async (botId: string): Promise<PodThread[]> => {
    const answer = readHostMethodReply(
      await botChatTreeRead.request(client, { botId }),
      botChatTreeRead.interpret
    )
    if (answer.kind !== 'answered') {
      throw new Error('チャット一覧を読めませんでした')
    }
    return orderBotChats(answer.value.chats).map(podThreadFromChat)
  }

  return {
    source: 'rpc',
    getHost() {
      return {
        hostId: host.id,
        name: host.name,
        path: podConnectionPath(client),
        state: podHostState(client.getState())
      }
    },
    subscribeHost(listener) {
      const offState = client.onStateChange(() => listener())
      const offPath = client.onConnectionPathChange?.(listener) ?? (() => {})
      return () => {
        offState()
        offPath()
      }
    },
    async listBots() {
      const answer = readHostMethodReply(await botsListRead.request(client), botsListRead.interpret)
      if (answer.kind !== 'answered') {
        throw new Error('Bot 一覧を読めませんでした')
      }
      const bots = answer.value.bots.map((bot) => podBotFromListing(bot, answer.value.needsYou))
      // Fill each row's preview and activity from its Home Chat, a bounded number at a time.
      const previews = await Promise.all(
        bots
          .slice(0, RPC_POD_CHAT_PREVIEW_READS)
          .map((bot) => readThreads(bot.id).catch(() => null))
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
          lastActiveAt:
            Math.max(bot.lastActiveAt ?? 0, ...threads.map((t) => t.lastActiveAt)) || null
        }
      })
    },
    listThreads: readThreads,
    async startThread(botId) {
      const started = botSessionStart.interpret(await botSessionStart.request(client, { botId }))
      return started.sessionId
    },
    openTranscript(chatId, listener, onError) {
      const holderId = structuredAgentSessionHolderId('pod-chat')
      const held = callAgentSession(client, 'agentSession.hold', { sessionId: chatId, holderId })
      let ended = false
      let unsubscribe: () => void = () => {}
      let state = emptyPodTranscriptState(chatId)
      open.set(chatId, state)
      void subscribeTranscriptAfterHold(client, held, () => ended)(
        { sessionId: chatId },
        (event) => {
          if (ended) {
            return
          }
          state = reducePodTranscript(state, event)
          open.set(chatId, state)
          listener(podTranscriptView(state), isPodTranscriptSnapshot(event))
        },
        (error) => onError(agentSessionReadFailureText(error) || '会話を読めませんでした'),
        () => {}
      ).then((subscription) => {
        if (ended) {
          subscription.unsubscribe()
        } else {
          unsubscribe = subscription.unsubscribe
        }
      })
      return () => {
        ended = true
        unsubscribe()
        if (open.get(chatId) === state) {
          open.delete(chatId)
        }
        void held
          .then(() =>
            callAgentSession(
              client,
              'agentSession.release',
              { sessionId: chatId, holderId },
              undefined,
              {
                failWhenDisconnected: true
              }
            )
          )
          .catch(() => undefined)
      }
    },
    async uploadImage(chatId, image) {
      const stored = await uploadMobileAgentSessionAttachment(client, {
        sessionId: chatId,
        name: image.name,
        base64: image.base64
      })
      return stored.path
    },
    async send(chatId, message) {
      const fence = open.get(chatId)?.fence
      if (fence === undefined || fence === null) {
        return NOT_OPEN
      }
      let error: string | null = null
      const outcome = await sendMobileStructuredAgentSessionMessage({
        client,
        sessionId: chatId,
        expectedRuntimeFence: fence,
        text: message.text,
        attachments: message.imagePaths.map((path) => ({ path, previewUri: '' })),
        clientMessageId: structuredSessionOperationId(),
        onError: (text) => {
          error = text
        }
      })
      if (outcome === 'accepted' || outcome === 'queued') {
        return { status: 'accepted' }
      }
      return outcome === 'unknown'
        ? { status: 'unknown' }
        : { status: 'rejected', message: error ?? '送信できませんでした' }
    },
    async answer(chatId, prompt, pick) {
      const build = podAnswerRequest(prompt, pick)
      if (!build.ok) {
        return {
          status: 'rejected',
          message:
            build.reason === 'not-pending' ? 'この質問は回答済みです' : '選択内容を確認してください'
        }
      }
      if (build.request.method === 'bots.items.owner.comment') {
        return answerPodItemAsk(client, build.request.fields, capabilities())
      }
      const fence = open.get(chatId)?.fence
      if (fence === undefined || fence === null) {
        return NOT_OPEN
      }
      return writeOutcome(
        await requestStructuredAgentSessionMutation({
          client,
          method: build.request.method,
          fingerprintMethod: build.request.method,
          sessionId: chatId,
          expectedRuntimeFence: fence,
          fields: build.request.fields
        })
      )
    },
    listItemAsks: (botId, itemsChatId) => readPodItemAsks(client, botId, itemsChatId),
    readImage: (path, workspaceId, signal) => readPodHostImage(client, path, workspaceId, signal),
    async readVisual(chatId, file) {
      const read = await readMobileNativeChatVisual({ client, sessionId: chatId }, file)
      return read.kind === 'ready'
        ? { kind: 'ready', html: read.html }
        : { kind: 'unavailable', reason: read.kind }
    }
  }
}
