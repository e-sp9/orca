import type { PodMessage } from './pod-chat-model'

export function podPromptPreview(message: PodMessage): string {
  const line = (text: string) => text.trim().split(/\r?\n/)[0]
  if (message.kind === 'approval') {
    return line(message.title || message.description || '')
  }
  if (message.kind === 'ask' || message.kind === 'item-ask') {
    const open = message.questions.find(
      (q) => !message.answered[q.id]?.length && !message.answeredText?.[q.id]
    )
    if (message.kind === 'item-ask' && !open?.question) {
      return line(`#${message.itemNumber} ${message.itemTitle}`)
    }
    return line(open?.question ?? message.questions[0]?.question ?? '')
  }
  return ''
}
