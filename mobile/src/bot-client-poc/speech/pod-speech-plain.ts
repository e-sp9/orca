// A reply the Markdown parser gives back unread (nested past its limit, core/pod-markdown.ts), read
// as plain paragraphs with its code told apart, so pod-speech-text.ts never reads code aloud.
import { podParseMarkdown } from '../core/pod-markdown'
import type { PodMdBlock, PodMdSpan } from '../core/pod-markdown-model'
import { podPushText } from '../core/pod-markdown-model'

/** A fence line: opening or closing a code block, inside quotes or a list too. */
const FENCE = /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+)*(`{3,}|~{3,})/
const INLINE_CODE = /`([^`\n]+)`/g

/** Plain text with its inline code spans told apart. */
function plainSpans(text: string): PodMdSpan[] {
  const spans: PodMdSpan[] = []
  let at = 0
  INLINE_CODE.lastIndex = 0
  for (let match = INLINE_CODE.exec(text); match; match = INLINE_CODE.exec(text)) {
    podPushText(spans, text.slice(at, match.index))
    spans.push({ type: 'code', value: match[1] ?? '' })
    at = match.index + match[0].length
  }
  podPushText(spans, text.slice(at))
  return spans
}

/**
 * The reply as plain paragraphs with its code told apart, for a reply the parser gives back unread
 * (nested past its limit): a fence runs to the first closing one of its kind, or to the end.
 */
function plainBlocks(source: string): PodMdBlock[] {
  const blocks: PodMdBlock[] = []
  let lines: string[] = []
  let fence: string | null = null
  const flush = () => {
    if (lines.length > 0) {
      blocks.push({ type: 'paragraph', spans: plainSpans(lines.join('\n')) })
      lines = []
    }
  }
  for (const line of source.split('\n')) {
    const match = FENCE.exec(line)
    const mark = match?.[1]
    if (fence !== null) {
      // Closed by a fence of its kind, at least as long, with nothing after it.
      const after = match ? line.slice(match[0].length) : ''
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !after.trim()) {
        fence = null
      }
      continue
    }
    if (mark) {
      flush()
      blocks.push({ type: 'code', lang: null, value: '' })
      fence = mark
      continue
    }
    lines.push(line)
  }
  flush()
  return blocks
}

/** The reply in blocks, as the chat draws it; one the parser gave back as written (a lone plain
 *  paragraph of the whole reply) is read without its code. */
export function podSpeechBlocks(source: string): readonly PodMdBlock[] {
  const blocks = podParseMarkdown(source)
  const only = blocks.length === 1 ? blocks[0] : undefined
  const span = only?.type === 'paragraph' && only.spans.length === 1 ? only.spans[0] : undefined
  return span?.type === 'text' && span.value === source ? plainBlocks(source) : blocks
}
