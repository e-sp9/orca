import type { PodCardActions } from './pod-bot-card'
// The one seam between PodChat's UI and a host. `rpc-pod-chat` implements it over the official
// transport (Direct / Relay, E2EE, reconnect); `mock-pod-chat` implements it in memory for
// previews and tests. Keeping the UI on this interface is what lets upstream transport changes
// land without touching PodChat screens.
import type { PodAlertSource } from './pod-notify-model'
import type {
  PodBot,
  PodHostLink,
  PodImageDraft,
  PodItemAskMessage,
  PodPromptMessage,
  PodPromptPick,
  PodThread,
  PodThreadDeleteOutcome,
  PodThreadDeletion,
  PodTranscript,
  PodVisualRead,
  PodVisualSource,
  PodMessage,
  PodWriteOutcome
} from './pod-chat-model'
import type {
  PodUsageProviderId,
  PodUsageRefreshOutcome,
  PodUsageState,
  PodUsageSwitchOutcome
} from './pod-usage-model'

export type PodTranscriptListener = (transcript: PodTranscript, snapshot: boolean) => void

/** What the host announces about its bots, for the screens' re-reads. */
export type PodBotNotice =
  /** A bot's work changed (its chats, a reply, a worker starting or settling): the bots it names,
   *  null for any bot (an older host's notice names none). */
  | { kind: 'changed'; botIds: readonly string[] | null }
  /** Announcements flow; `replayed` after a gap in which some may have been missed. */
  | { kind: 'ready'; replayed: boolean }
  /** They stopped until the stream is back: the screens read on their own meanwhile. */
  | { kind: 'lost' }

export type PodBotListReadOptions = {
  /** The selected bot has its own tree reader. */
  skipTreeBotId?: string
  canRead?: () => boolean
  onTree?: (botId: string, threads: readonly PodThread[]) => void
}

export interface PodChatFacade {
  readonly source: 'rpc' | 'mock'
  readonly botCards?: PodCardActions
  readonly alerts?: PodAlertSource
  /** A socket with no Relay fallback, owned only while the screen's transport is gone. */
  openDirectAlerts?(): { facade: PodChatFacade; release(): void } | null
  reconnect?(): void
  getHost(): PodHostLink
  subscribeHost(listener: () => void): () => void
  /** Reads (lists, items, images) repeat on their own across a connection switch; `signal` stops
   *  them once the screen moved on. A failed list rejects with a PodReadError. */
  listBots(signal?: AbortSignal, options?: PodBotListReadOptions): Promise<PodBot[]>
  /** Home first, then needs-you, replying, newest; closed chats last. */
  listThreads(botId: string, signal?: AbortSignal): Promise<PodThread[]>
  /** The host's announcements that its bots changed (chats, replies, workers). Absent where none
   *  come (the demo host). Returns the unsubscribe. */
  subscribeBotChanges?(listener: (notice: PodBotNotice) => void, scope?: 'catalog'): () => void
  /** A new chat with the bot; resolves to its chat id. */
  startThread(botId: string): Promise<string>
  /** Whether `deleteThread` can reach the host now; absent where the host never deletes. */
  threadDeletion?(): PodThreadDeletion
  /** Deletes a chat on the host for good (its record, journal and tabs), by its stable chat id.
   *  Rejects when the request itself failed (offline, timed out): the chat may still be there. */
  deleteThread?(itemsChatId: string): Promise<PodThreadDeleteOutcome>
  /** Closes the chat's desktop tab; its conversation stays and keeps working in the background. */
  closeThreadTab?(chatId: string): Promise<void>
  /** Streams one chat: a snapshot first, then each change. Returns the unsubscribe. */
  openTranscript(
    chatId: string,
    listener: PodTranscriptListener,
    onError: (message: string) => void
  ): () => void
  /** Uploads one image into the chat's attachment folder on the host; resolves to its host path. */
  uploadImage(chatId: string, image: Pick<PodImageDraft, 'name' | 'base64'>): Promise<string>
  /** Generates a host operation ID so a retry can reconcile an unconfirmed send. */
  newSendOperationId?(): string
  /** Sends text and already-uploaded image paths to an open chat. */
  send(
    chatId: string,
    message: { text: string; imagePaths: readonly string[]; operationId?: string }
  ): Promise<PodWriteOutcome>
  /** Visible Needs you items grouped by their stable chat ID. */
  listNeedsYouByChat(
    botId: string,
    staleDays: number | null,
    signal?: AbortSignal
  ): Promise<ReadonlyMap<string, number>>
  /** The bot's items waiting on the owner with an open ask, scoped to one chat when `itemsChatId` is set. */
  listItemAsks(
    botId: string,
    itemsChatId: string | null,
    signal?: AbortSignal,
    /** Recent comments can arrive after the asks. Aborting the read cancels delivery. */
    onMedia?: (messages: PodMessage[]) => void
  ): Promise<PodItemAskMessage[]>
  /** Answers a chat's question or approval, or an item's ask (a comment naming the ask). */
  answer(chatId: string, prompt: PodPromptMessage, pick: PodPromptPick): Promise<PodWriteOutcome>
  /** An image on the host as a data URI; null when it can't be read (the bubble keeps a placeholder).
   *  `workspaceId`: the chat's workspace, for images outside the attachment store. `signal` stops
   *  the read when the image leaves the screen; an aborted read resolves to null. */
  readImage(
    path: string,
    workspaceId: string | null,
    signal?: AbortSignal,
    chatId?: string,
    refresh?: boolean
  ): Promise<string | null>
  readVisual(
    chatId: string,
    file: string,
    signal?: AbortSignal,
    source?: PodVisualSource,
    workspaceId?: string | null
  ): Promise<PodVisualRead>
  /** The picture the desktop set for a bot (its `upload:<version>` avatar) as a
   *  `data:image/png;base64,…` URI, null for an empty upload read, undefined for an unsupported host.
   *  Rejects when the read itself failed, so it can go again later. */
  readBotAvatar?(botId: string, signal?: AbortSignal): Promise<string | null | undefined>
  /** The host's AI usage (Claude, ChatGPT, Gemini): the state as it stands at once, then each
   *  change. While anything listens the host keeps reading it, so a screen listens only in front
   *  and connected. Absent where the host can't tell it. Returns the unsubscribe. */
  subscribeUsage?(listener: (state: PodUsageState) => void): () => void
  /** Asks the host to read every provider's usage again now; one at a time, then a short pause. */
  refreshUsage?(): Promise<PodUsageRefreshOutcome>
  /** The usage sheet opened: other logins' usage is read again, without forcing the providers,
   *  when one is unread or old (and nothing was read in the last minute). */
  readStaleUsage?(): void
  /** Makes the host use another of a provider's logins (`accountKey` from the usage's account
   *  list, `revision` the list's revision the question was asked under: a list that changed since
   *  sends nothing). One switch at a time and never with 今すぐ更新; the account list shows the
   *  change only once the host's own answer does, and an answer that never comes is not sent
   *  again. */
  switchUsageAccount?(
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number
  ): Promise<PodUsageSwitchOutcome>
}
