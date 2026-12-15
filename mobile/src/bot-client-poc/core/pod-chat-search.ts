// Search inside the open chat, on the phone alone: nothing is asked of the host. A row matches
// when its words (a message's body, a card's heading) hold the query, whatever its letter case or
// width. Hits are kept in the chat's own order, so "1 / 3" counts from the top and the arrows move
// the way the chat scrolls.
import { podParseMarkdown } from './pod-markdown'
import { podInlineSpans } from './pod-markdown-layout'
import { podSpansText } from './pod-markdown-model'
import type { PodAskQuestion, PodMessage } from './pod-chat-model'

/** Letter case and width folded away: `Ｅ２Ｅ` finds `e2e`, `ｶﾅ` finds `カナ`. */
function fold(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

/** A bot's Markdown as the words it draws, line by line (`**` and link targets never match). */
function plain(markdown: string): string {
  return podSpansText(podInlineSpans(podParseMarkdown(markdown)))
}

function headings(questions: readonly PodAskQuestion[]): string[] {
  return questions.flatMap((question) => [
    question.header ? plain(question.header) : '',
    plain(question.question)
  ])
}

/** The words a search reads in one row: a message's body, or a card's headings. */
export function podSearchableText(message: PodMessage): string {
  switch (message.kind) {
    case 'text':
      // Your own words are drawn as typed, so they are searched as typed.
      return message.role === 'user' ? message.text : plain(message.text)
    case 'bot-card':
      return [message.heading, message.title, message.detail].join('\n')
    case 'visual':
      return [message.title ?? '', message.file].join('\n')
    case 'image':
      return ''
    case 'ask':
      return headings(message.questions).join('\n')
    case 'item-ask':
      return [`#${message.itemNumber} ${message.itemTitle}`, ...headings(message.questions)].join(
        '\n'
      )
    case 'approval':
      return [plain(message.title), plain(message.description ?? '')].join('\n')
  }
}

const foldedText = new WeakMap<PodMessage, string>()

/** The ids of the rows holding `query`, top to bottom; none for an empty query. */
export function podChatSearchHits(messages: readonly PodMessage[], query: string): string[] {
  const needle = fold(query).trim()
  if (needle.length === 0) {
    return []
  }
  const hits: string[] = []
  for (const message of messages) {
    let text = foldedText.get(message)
    if (text === undefined) {
      text = fold(podSearchableText(message))
      foldedText.set(message, text)
    }
    if (text.includes(needle)) {
      hits.push(message.id)
    }
  }
  return hits
}

/**
 * Which hit is shown: the one the reader moved to while it still matches, otherwise the newest (the
 * chat opens at its end, so the nearest hit is the last). -1 when nothing matches.
 */
export function podSearchIndex(hits: readonly string[], wantedId: string | null): number {
  const kept = wantedId === null ? -1 : hits.indexOf(wantedId)
  return kept === -1 ? hits.length - 1 : kept
}

/** One step up (-1) or down (1) the hits, round the ends. -1 when there are none. */
export function podSearchStep(count: number, index: number, step: 1 | -1): number {
  if (count <= 0) {
    return -1
  }
  return (((Math.max(0, index) + step) % count) + count) % count
}

/** "2 / 3": which hit of how many, counted from the top; "0 / 0" when nothing matches. */
export function podSearchCount(index: number, count: number): string {
  return count <= 0 || index < 0 ? '0 / 0' : `${index + 1} / ${count}`
}
