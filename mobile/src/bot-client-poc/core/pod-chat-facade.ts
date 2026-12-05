// The one seam between PodChat's UI and a host. `rpc-pod-chat` implements it over the official
// transport (Direct / Relay, E2EE, reconnect); `mock-pod-chat` implements it in memory for
// previews and tests. Keeping the UI on this interface is what lets upstream transport changes
// land without touching PodChat screens.
import type {
  PodBot,
  PodHostLink,
  PodImageDraft,
  PodPromptMessage,
  PodPromptPick,
  PodThread,
  PodTranscript,
  PodVisualRead,
  PodWriteOutcome
} from './pod-chat-model'

export type PodTranscriptListener = (transcript: PodTranscript) => void

export interface PodChatFacade {
  readonly source: 'rpc' | 'mock'
  getHost(): PodHostLink
  subscribeHost(listener: () => void): () => void
  listBots(): Promise<PodBot[]>
  /** Home first, then needs-you, replying, newest; closed chats last. */
  listThreads(botId: string): Promise<PodThread[]>
  /** A new chat with the bot; resolves to its chat id. */
  startThread(botId: string): Promise<string>
  /** Streams one chat: a snapshot first, then each change. Returns the unsubscribe. */
  openTranscript(
    chatId: string,
    listener: PodTranscriptListener,
    onError: (message: string) => void
  ): () => void
  /** Uploads one image into the chat's attachment folder on the host; resolves to its host path. */
  uploadImage(chatId: string, image: Pick<PodImageDraft, 'name' | 'base64'>): Promise<string>
  /** Sends text and already-uploaded image paths to an open chat. */
  send(
    chatId: string,
    message: { text: string; imagePaths: readonly string[] }
  ): Promise<PodWriteOutcome>
  answer(chatId: string, prompt: PodPromptMessage, pick: PodPromptPick): Promise<PodWriteOutcome>
  readVisual(chatId: string, file: string): Promise<PodVisualRead>
}
