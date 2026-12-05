// What the open chat draws: its transcript, then the bot's items waiting on the owner in that chat,
// with every card this phone answered shown as answered until the host agrees (or stops listing it).
import type { PodItemAskMessage, PodMessage, PodPromptMessage } from './pod-chat-model'

export function podShownMessages(
  transcript: readonly PodMessage[],
  itemAsks: readonly PodItemAskMessage[],
  answeredHere: ReadonlyMap<string, PodPromptMessage>,
  /** The open chat's `itemsChatId`: only its own answered items stay on screen. */
  itemsChatId: string | null
): PodMessage[] {
  const overlay = (message: PodMessage): PodMessage =>
    (message.kind === 'ask' || message.kind === 'approval' || message.kind === 'item-ask') &&
    message.state === 'pending'
      ? (answeredHere.get(message.id) ?? message)
      : message
  const listed = new Set(itemAsks.map((ask) => ask.id))
  // An item the host stops listing once answered keeps its answered card for the rest of the visit.
  const answeredItems = [...answeredHere.values()].filter(
    (prompt): prompt is PodItemAskMessage =>
      prompt.kind === 'item-ask' && prompt.chatId === itemsChatId && !listed.has(prompt.id)
  )
  return [...transcript.map(overlay), ...answeredItems, ...itemAsks.map(overlay)]
}
