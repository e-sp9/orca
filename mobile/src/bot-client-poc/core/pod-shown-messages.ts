import { podIsWaiting } from './pod-waiting-jump'
import type { PodItemAskMessage, PodMessage, PodPromptMessage } from './pod-chat-model'
import { podValidTime } from './pod-time'

export function podShownMessages(
  transcript: readonly PodMessage[],
  itemAsks: readonly PodItemAskMessage[],
  answeredHere: ReadonlyMap<string, PodPromptMessage>,
  /** The open chat's `itemsChatId`: only its own answered items stay on screen. */
  itemsChatId: string | null,
  itemMedia: readonly PodMessage[] = []
): PodMessage[] {
  const confirmedHere = (id: string) => {
    const local = answeredHere.get(id)
    return local?.state === 'answered' ? local : undefined
  }
  const overlay = (message: PodMessage): PodMessage =>
    (message.kind === 'ask' || message.kind === 'approval' || message.kind === 'item-ask') &&
    message.state === 'pending'
      ? (confirmedHere(message.id) ?? message)
      : message
  const listed = new Set([...itemAsks, ...itemMedia].map((ask) => ask.id))
  // An item the host stops listing once answered keeps its answered card for the rest of the visit.
  const answeredItems = [...answeredHere.values()].filter(
    (prompt): prompt is PodItemAskMessage =>
      prompt.kind === 'item-ask' && prompt.chatId === itemsChatId && !listed.has(prompt.id)
  )
  const ordered = podPlaceByTime(transcript.map(overlay), [
    ...answeredItems,
    ...itemMedia,
    ...itemAsks.map(overlay)
  ])
  // Partition after applying confirmed answers so a settled card immediately regains its journal slot.
  const history: PodMessage[] = []
  const pending: PodMessage[] = []
  for (const row of ordered) {
    if (podIsWaiting(row)) {
      pending.push(row)
    } else {
      history.push(row)
    }
  }
  return history.concat(pending)
}

/** The first index whose time is past `at`, in times that never decrease (`times.length` if none). */
function firstAfter(times: readonly number[], at: number): number {
  let low = 0
  let high = times.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((times[middle] ?? Number.POSITIVE_INFINITY) > at) {
      high = middle
    } else {
      low = middle + 1
    }
  }
  return low
}

/**
 * Puts each card before the first transcript row said after it. The rows' clock only moves forward
 * (each row counts as said no earlier than the rows above it, so a row the host timed out of order
 * never splits a run), and a row without a usable time counts as said with the row before. A card
 * said at the same moment as a row follows that row. A card with no usable time, or newer than every
 * row, goes last. Cards in one place go oldest first, then as given.
 */
export function podPlaceByTime(
  rows: readonly PodMessage[],
  cards: readonly PodMessage[]
): PodMessage[] {
  if (cards.length === 0) {
    return [...rows]
  }
  // Each row's place on a clock that never runs backwards: O(N).
  const rowTimes: number[] = []
  let carried = Number.NEGATIVE_INFINITY
  for (const row of rows) {
    const at = podValidTime(row.at)
    if (at !== null && at > carried) {
      carried = at
    }
    rowTimes.push(carried)
  }
  // Each card's slot by binary search: O(M log N), then oldest first within a slot.
  const placed = cards.map((card, order) => {
    const at = podValidTime(card.at)
    return {
      card,
      order,
      at: at ?? Number.POSITIVE_INFINITY,
      slot: at === null ? rows.length : firstAfter(rowTimes, at)
    }
  })
  // A copy sorted in place: Hermes (the app's engine) has no Array#toSorted.
  placed.sort((a, b) => a.slot - b.slot || a.at - b.at || a.order - b.order)
  // One pass appending into the output: O(N + M).
  const shown: PodMessage[] = []
  let next = 0
  for (let index = 0; index <= rows.length; index += 1) {
    for (let card = placed[next]; card && card.slot === index; card = placed[next]) {
      shown.push(card.card)
      next += 1
    }
    const row = rows[index]
    if (row) {
      shown.push(row)
    }
  }
  return shown
}
