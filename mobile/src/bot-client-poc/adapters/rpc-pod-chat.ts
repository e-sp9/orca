// PodChat over the official phone transport. Every call goes through an operation or helper the
// official app already uses (typed RPC operations, the structured-session mutation envelope, the
// attachment uploader, the visual reader), so Direct / Relay, E2EE and reconnect stay upstream's.
import { agentSessionAttachmentUploadIdOfPath } from '../../../../src/shared/agent-session/agent-session-attachments'
import type { AgentSessionSendResult } from '../../../../src/shared/agent-session/agent-session-wire'
import { structuredAgentSessionSendBody } from '../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredAgentSessionBlocksTooLarge } from '../../../../src/shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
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
import { readMobileNativeChatVisual } from '../../session/native-chat/visual/mobile-native-chat-visual-read'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podAnswerRequest } from '../core/pod-ask-answer'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodConnectionPath, PodHostLink, PodWriteOutcome } from '../core/pod-chat-model'
import { podReadAgainIfSwitched } from '../core/pod-read-recovery'
import {
  answerPodItemAsk,
  readPodHostImage,
  readPodItemAsks,
  readPodNeedsYouByChat
} from './rpc-pod-chat-items'
import { createRpcPodChatLists, type SeenPodPreview } from './rpc-pod-chat-lists'
import { createRpcPodChatSessions, podThreadDeletion } from './rpc-pod-chat-sessions'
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

export function podConnectionPath(client: Pick<RpcClient, 'getActivePath'>): PodConnectionPath {
  const path = client.getActivePath?.()
  return path === 'relay' ? 'relay' : path === 'lan' || path === 'tailscale' ? 'direct' : 'unknown'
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
  /** The waits before a read interrupted by a connection switch goes again (tests pass zeros). */
  retryDelaysMs?: readonly number[]
}): PodChatFacade {
  const { client, host } = deps
  const capabilities = deps.capabilities ?? (() => [])
  // The latest state of each open chat: writes need its runtime fence.
  const open = new Map<string, PodTranscriptState>()
  const delaysMs = deps.retryDelaysMs
  const seenPreviews = new Map<string, SeenPodPreview>()
  const lists = createRpcPodChatLists(client, delaysMs, seenPreviews)
  const sessions = createRpcPodChatSessions(client)

  return {
    source: 'rpc',
    newSendOperationId: structuredSessionOperationId,
    getHost() {
      const epoch = client.getGeneration?.()
      return {
        hostId: host.id,
        name: host.name,
        path: podConnectionPath(client),
        state: podHostState(client.getState()),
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
    async startThread(botId) {
      const started = botSessionStart.interpret(await botSessionStart.request(client, { botId }))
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
          const transcript = podTranscriptView(state)
          const lastWords =
            transcript.messages.findLast(
              (row) => row.kind === 'text' && row.role === 'assistant'
            ) ?? transcript.messages.findLast((row) => row.kind === 'text')
          let lastActiveAt = 0
          // Compare host timestamps from the same transcript as the preview, including turn settlement.
          for (const item of state.items.values()) {
            // A turn closed by crash recovery settles at `recoveredAt`, as the host's list reads it.
            lastActiveAt = Math.max(lastActiveAt, item.observedAt, item.recoveredAt ?? 0)
            if (item.body.kind === 'turn') {
              lastActiveAt = Math.max(lastActiveAt, item.body.completedAt ?? 0)
            }
          }
          seenPreviews.delete(chatId)
          seenPreviews.set(chatId, {
            text: lastWords?.kind === 'text' ? botChatPreviewText(lastWords.text) || null : null,
            lastActiveAt
          })
          if (seenPreviews.size > 64) {
            const oldest = seenPreviews.keys().next()
            if (!oldest.done) {
              seenPreviews.delete(oldest.value)
            }
          }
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
    listNeedsYouByChat: (botId, staleDays, signal) =>
      readPodNeedsYouByChat(client, botId, staleDays, Date.now(), { signal, delaysMs }),
    listItemAsks: (botId, itemsChatId, signal) =>
      readPodItemAsks(client, botId, itemsChatId, Date.now(), { signal, delaysMs }),
    readImage: (path, workspaceId, signal) =>
      readPodHostImage(client, path, workspaceId, signal, delaysMs),
    async readVisual(chatId, file, signal) {
      const read = await podReadAgainIfSwitched(
        () => readMobileNativeChatVisual({ client, sessionId: chatId }, file, signal),
        {
          missed: (each) => each.kind === 'unreachable',
          epoch: () => client.getGeneration?.(),
          signal,
          delaysMs
        }
      )
      return read.kind === 'ready'
        ? { kind: 'ready', html: read.html }
        : { kind: 'unavailable', reason: read.kind }
    }
  }
}
