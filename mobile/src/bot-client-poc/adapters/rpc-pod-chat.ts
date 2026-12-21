// PodChat over the official phone transport. Every call goes through an operation or helper the
// official app already uses (typed RPC operations, the structured-session mutation envelope, the
// attachment uploader, the visual reader), so Direct / Relay, E2EE and reconnect stay upstream's.
import { chatJa } from '../locales/pod-chat-ja'
import { rpcPodBotCards } from './rpc-pod-bot-cards'
import { rpcPodAlerts } from './rpc-pod-alerts'
import { agentSessionAttachmentUploadIdOfPath } from '../../../../src/shared/agent-session/agent-session-attachments'
import type { AgentSessionSendResult } from '../../../../src/shared/agent-session/agent-session-wire'
import { structuredAgentSessionSendBody } from '../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredAgentSessionBlocksTooLarge } from '../../../../src/shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { AGENT_SESSION_MESSAGE_TOO_LARGE_PARTS } from '../../../../src/shared/agent-session/failures/agent-session-refusal-notice'
import { structuredAgentSessionHolderId } from '../../../../src/shared/agent-session/view/structured-agent-session-holder'
import { botSessionStart } from '../../bots/bot-sheet-operations'
import { translate } from '../../i18n/mobile-i18n'
import { mobileAgentSessionWriteNoticeText } from '../../session/native-chat/agent-session/agent-session-write-notice-copy'
import { uploadMobileAgentSessionAttachment } from '../../files/attachments/mobile-agent-session-attachment-upload'
import {
  agentSessionReadFailureText,
  callAgentSession,
  requestStructuredAgentSessionMutation
} from '../../session/native-chat/agent-session/mobile-structured-agent-session-rpc'
import { mobileStructuredSendDelivery } from '../../session/native-chat/composer/delivery/mobile-structured-send-delivery'
import { subscribeTranscriptAfterHold } from '../../session/native-chat/agent-session/mobile-structured-transcript-subscription'
import { structuredSessionOperationId } from '../../session/native-chat/agent-session/structured-session-operation-id'
import { createPodMediaReader } from './rpc-pod-media'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podAnswerRequest } from '../core/pod-ask-answer'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodConnectionPath, PodHostLink, PodWriteOutcome } from '../core/pod-chat-model'

import { answerPodItemAsk, createPodItemReader, readPodNeedsYou } from './rpc-pod-chat-items'
import {
  createRpcPodChatLists,
  rememberPodTranscriptPreview,
  type SeenPodPreview
} from './rpc-pod-chat-lists'
import { createRpcPodChatSessions, podThreadDeletion } from './rpc-pod-chat-sessions'
import { createRpcPodChatUsage } from './rpc-pod-chat-usage'
import { subscribeRpcPodBotChanges } from './rpc-pod-bot-changes'
import {
  emptyPodTranscriptState,
  isPodTranscriptSnapshot,
  podTranscriptView,
  reducePodTranscript,
  type PodTranscriptState
} from '../core/pod-transcript'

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

export function podConnectionPath(
  client: Pick<RpcClient, 'getActivePath' | 'getPendingPath'>,
  endpoint?: string
): PodConnectionPath {
  const path = client.getActivePath?.()
  if (path === 'relay' || client.getPendingPath?.() === 'relay') {
    return 'relay'
  }
  if (endpoint !== undefined) {
    try {
      const url = new URL(endpoint)
      if (/(^|\.)relay\.onorca\.dev\.?$/i.test(url.hostname)) {
        return 'relay'
      }
      if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
        return 'unknown'
      }
    } catch {
      return 'unknown'
    }
  }
  return path === 'lan' || path === 'tailscale' ? 'direct' : 'unknown'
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
  message: chatJa.waitForChat
}

export function createRpcPodChat(deps: {
  client: RpcClient
  host: { id: string; name: string; endpoint?: string }
  /** The host's runtime capabilities (`useHostStatusGates`), read at each write. */
  capabilities?: () => readonly string[]
  /** The waits before a read interrupted by a connection switch goes again (tests pass zeros). */
  retryDelaysMs?: readonly number[]
}): Required<Omit<PodChatFacade, 'openDirectAlerts' | 'reconnect'>> {
  const { client, host } = deps
  const capabilities = deps.capabilities ?? (() => [])
  // The latest state of each open chat: writes need its runtime fence.
  const open = new Map<string, PodTranscriptState>()
  // The last chat opened: opening it again keeps what it saw of its turns.
  let lastOpened: PodTranscriptState | null = null
  const delaysMs = deps.retryDelaysMs
  const seenPreviews = new Map<string, SeenPodPreview>()
  const lists = createRpcPodChatLists(client, delaysMs, seenPreviews)
  const sessions = createRpcPodChatSessions(client)
  const usage = createRpcPodChatUsage(client, capabilities)

  return {
    source: 'rpc',
    botCards: rpcPodBotCards(client),
    alerts: rpcPodAlerts(client),
    newSendOperationId: structuredSessionOperationId,
    getHost() {
      const epoch = client.getGeneration?.()
      const state = client.getState()
      return {
        hostId: host.id,
        name: host.name,
        path: podConnectionPath(client, host.endpoint),
        state: podHostState(state),
        ...(state === 'reconnecting' || state === 'auth-failed' ? { connectionDetail: state } : {}),
        ...(epoch === undefined ? {} : { epoch })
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
    listBots: lists.listBots,
    readBotAvatar: lists.readBotAvatar,
    listThreads: lists.listThreads,
    subscribeBotChanges: (listener, scope) => subscribeRpcPodBotChanges(client, listener, scope),
    subscribeUsage: usage.subscribeUsage,
    refreshUsage: usage.refreshUsage,
    readStaleUsage: usage.readStaleUsage,
    switchUsageAccount: usage.switchUsageAccount,
    async startThread(botId) {
      // Offline it fails at once instead of waiting for a reconnect: the sheet stays to pick again.
      const started = botSessionStart.interpret(
        await botSessionStart.request(client, { botId }, { failWhenDisconnected: true })
      )
      return started.sessionId
    },
    threadDeletion: () => podThreadDeletion(capabilities(), podHostState(client.getState())),
    deleteThread: sessions.deleteThread,
    closeThreadTab: sessions.closeThreadTab,
    openTranscript(chatId, listener, onError) {
      const holderId = structuredAgentSessionHolderId('pod-chat')
      const held = callAgentSession(client, 'agentSession.hold', { sessionId: chatId, holderId })
      let ended = false
      let unsubscribe: () => void = () => {}
      let state = emptyPodTranscriptState(chatId, lastOpened)
      lastOpened = state
      open.set(chatId, state)
      void subscribeTranscriptAfterHold(client, held, () => ended)(
        { sessionId: chatId },
        (event) => {
          if (ended) {
            return
          }
          state = reducePodTranscript(state, event)
          lastOpened = state
          open.set(chatId, state)
          const transcript = podTranscriptView(state)
          rememberPodTranscriptPreview(seenPreviews, chatId, transcript.messages, state.items)
          listener(transcript, isPodTranscriptSnapshot(event))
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
    send: async (chatId, message) => {
      const fence = open.get(chatId)?.fence
      if (fence === undefined || fence === null) {
        return NOT_OPEN
      }
      const body = structuredAgentSessionSendBody(
        message.text,
        message.imagePaths.map((path) => ({ path, previewUri: '' }))
      )
      if (structuredAgentSessionBlocksTooLarge(body.blocks)) {
        return {
          status: 'rejected',
          message: mobileAgentSessionWriteNoticeText(
            AGENT_SESSION_MESSAGE_TOO_LARGE_PARTS,
            translate
          )
        }
      }
      const result = await requestStructuredAgentSessionMutation<AgentSessionSendResult>({
        client,
        method: 'agentSession.send',
        fingerprintMethod: 'agentSession.send',
        sessionId: chatId,
        expectedRuntimeFence: fence,
        fields: { body },
        clientOperationId: message.operationId
      })
      const { outcome, error } = mobileStructuredSendDelivery(result)
      if (outcome === 'accepted' || outcome === 'queued') {
        return { status: 'accepted' }
      }
      if (outcome === 'unknown') {
        return { status: 'unknown' }
      }
      const failure =
        result.status === 'refused' || result.status === 'failed' ? result.failure : null
      const details =
        failure?.kind === 'refused' && failure.code === 'agent_session_operation_invalid'
          ? failure.details
          : undefined
      const expired = details?.expiredAttachments
      const expiredImagePaths = expired
        ? message.imagePaths.filter((path) =>
            expired.some(({ uploadId }) => uploadId === agentSessionAttachmentUploadIdOfPath(path))
          )
        : details?.reason === 'attachmentExpired'
          ? message.imagePaths
          : undefined
      return {
        status: 'rejected',
        message: error ?? '送信できませんでした',
        ...(expiredImagePaths?.length ? { expiredImagePaths } : {})
      }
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
    listNeedsYou: (botId, staleDays, signal) =>
      readPodNeedsYou(client, botId, staleDays, Date.now(), { signal, delaysMs }),
    listItemAsks: createPodItemReader(client, delaysMs),
    ...createPodMediaReader(client, delaysMs)
  }
}
