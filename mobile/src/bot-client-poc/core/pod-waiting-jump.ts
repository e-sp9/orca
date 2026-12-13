// Earlier waiting cards may sit above the visible part of a long group.
import type { PodMessage } from './pod-chat-model'

/** A row's place in the chat's scroll content. */
export type PodRowBox = { top: number; height: number }

/** How much of a card's top must be in view for it to count as seen: its head and first line. */
export const POD_CARD_HEAD = 56

export function podIsWaiting(message: PodMessage): boolean {
  return (
    (message.kind === 'ask' || message.kind === 'approval' || message.kind === 'item-ask') &&
    message.state === 'pending'
  )
}

export function podReplyBeforeWaiting(
  messages: readonly PodMessage[],
  waiting: number
): string | null {
  if (!waiting) {
    return null
  }
  for (let i = messages.length - waiting - 1; i >= 0; i--) {
    const row = messages[i]
    if (
      row.kind === 'visual' ||
      ((row.kind === 'text' || row.kind === 'image') && row.role === 'assistant')
    ) {
      return row.id
    }
  }
  return null
}

export function podWaitingIds(messages: readonly PodMessage[]): string[] {
  return messages.filter(podIsWaiting).map((message) => message.id)
}

/**
 * The waiting cards whose head is above `visibleTop` (the first content row not covered by the
 * header), nearest first. Cards not laid out yet are left out.
 */
export function podWaitingAbove(
  waitingIds: readonly string[],
  boxes: ReadonlyMap<string, PodRowBox>,
  visibleTop: number
): string[] {
  const above: { id: string; top: number }[] = []
  for (const id of waitingIds) {
    const box = boxes.get(id)
    if (box && box.top + Math.min(box.height, POD_CARD_HEAD) <= visibleTop) {
      above.push({ id, top: box.top })
    }
  }
  above.sort((a, b) => b.top - a.top)
  return above.map((each) => each.id)
}

/** The scroll offset that brings a card's top just under the header. */
export function podJumpOffset(box: PodRowBox, coveredTop: number, margin = 12): number {
  return Math.max(0, box.top - coveredTop - margin)
}
