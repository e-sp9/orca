import type { PodMessage } from './pod-chat-model'
import { podParseMarkdown } from './pod-markdown'
import { podInlineSpans } from './pod-markdown-layout'
import { podSpansText } from './pod-markdown-model'

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/, 1)[0].trimEnd()
}

function markdownPreview(markdown: string): string {
  return firstLine(podSpansText(podInlineSpans(podParseMarkdown(markdown))))
}

function approvalMarkdownPreview(markdown: string): string {
  // The parser keeps a standalone bold delimiter as literal text.
  return markdown.trim() === '**' ? '' : markdownPreview(markdown)
}

export function podPromptPreview(message: PodMessage): string {
  if (message.kind === 'approval') {
    return (
      approvalMarkdownPreview(message.title) || approvalMarkdownPreview(message.description ?? '')
    )
  }
  if (message.kind === 'ask' || message.kind === 'item-ask') {
    const open = message.questions.find(
      (q) => !message.answered[q.id]?.length && !message.answeredText?.[q.id]
    )
    if (message.kind === 'item-ask' && !open?.question) {
      return firstLine(`#${message.itemNumber} ${message.itemTitle}`)
    }
    return markdownPreview(open?.question ?? message.questions[0]?.question ?? '')
  }
  return ''
}
