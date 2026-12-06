// What the open chat draws: its transcript with the bot's items waiting on the owner placed where
// they were asked, and every card this phone answered shown as answered until the host agrees (or
// stops listing it). A reply to an answer comes after its card, as the conversation happened.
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
  return podPlaceByTime(transcript.map(overlay), [...answeredItems, ...itemAsks.map(overlay)])
}

/**
 * Puts each card before the first transcript row said after it. A row without a time counts as said
 * with the row before it; a card said at the same moment as a row follows that row. A card with no
 * time, or newer than every row, goes last. Cards in one place go oldest first, then as given.
 */
export function podPlaceByTime(
  rows: readonly PodMessage[],
  cards: readonly PodMessage[]
): PodMessage[] {
  if (cards.length === 0) {
    return [...rows]
  }
  let carried = Number.NEGATIVE_INFINITY
  const rowTimes = rows.map((row) => {
    if (row.at !== null && Number.isFinite(row.at)) {
      carried = row.at
    }
    return carried
  })
  const slotOf = (card: PodMessage): number => {
    if (card.at === null || !Number.isFinite(card.at)) {
      return rows.length
    }
    const at = card.at
    const after = rowTimes.findIndex((time) => time > at)
    return after === -1 ? rows.length : after
  }
  const timeOf = (card: PodMessage): number =>
    card.at !== null && Number.isFinite(card.at) ? card.at : Number.POSITIVE_INFINITY
  // A copy sorted in place: Hermes (the app's engine) has no Array#toSorted.
  const slots = cards.map((card, order) => ({ card, order, slot: slotOf(card) }))
  slots.sort((a, b) => a.slot - b.slot || timeOf(a.card) - timeOf(b.card) || a.order - b.order)
  const bySlot = new Map<number, PodMessage[]>()
  for (const { card, slot } of slots) {
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), card])
  }
  return [
    ...rows.flatMap((row, index) => [...(bySlot.get(index) ?? []), row]),
    ...(bySlot.get(rows.length) ?? [])
  ]
}
