import type { PodTranscript } from './pod-chat-model'

export function podReplyArrival(previous: PodTranscript | null | undefined, next: PodTranscript) {
  const tail = next.messages.at(-1)
  if (
    !previous ||
    previous.chatId !== next.chatId ||
    next.ended ||
    tail?.kind !== 'text' ||
    tail.role !== 'assistant' ||
    !tail.text
  ) {
    return undefined
  }
  const last = previous.messages.at(-1)
  const prior =
    last?.id === tail.id ? last : previous.messages.find((message) => message.id === tail.id)
  if (prior && (prior.kind !== 'text' || !tail.text.startsWith(prior.text))) {
    return undefined
  }
  if (previous.arrival?.id === tail.id) {
    return previous.arrival
  }
  if (prior?.text === tail.text) {
    return undefined
  }
  return { id: tail.id, from: prior?.text.length ?? 0 }
}
