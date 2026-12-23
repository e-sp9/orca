// A reply the Markdown parser gives back unread (nested past its limit, core/pod-markdown.ts), read
// as plain paragraphs with its code told apart, so pod-speech-text.ts never reads code aloud.
import { podParseMarkdown } from '../core/pod-markdown'
import type { PodMdBlock, PodMdSpan } from '../core/pod-markdown-model'
import { podPushText } from '../core/pod-markdown-model'
import { escapeJoinedUncPaths } from './pod-speech-paths'

/** A fence line: opening or closing a code block, inside quotes and lists nested in any order
 *  (`- > ```sh`, `> 1. ```, `> - > ~~~`). Each mark is one character, so the spaces after it are
 *  never tried two ways. */
const FENCE = /^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*(`{3,}|~{3,})/
/** A run of backticks, which opens or closes an inline code span of the same length. */
const TICKS = /`+/g
/** A blank line, inside a quote too: no inline code runs past it. */
const BLANK_LINE = /\n[ \t>]*\n/
/** A line break inside inline code and the quote marks starting the next line: a space. */
const CODE_BREAK = /[ \t]*\n[ \t>]*/g

/** Plain text with its inline code spans told apart, as Markdown reads them: a run of backticks
 *  up to the next run of the same length, across line breaks but not a blank line. */
function plainSpans(text: string): PodMdSpan[] {
  const spans: PodMdSpan[] = []
  let at = 0
  TICKS.lastIndex = 0
  for (let open = TICKS.exec(text); open; open = TICKS.exec(text)) {
    const start = open.index + open[0].length
    let close = TICKS.exec(text)
    while (close && close[0].length !== open[0].length) {
      close = TICKS.exec(text)
    }
    const code = close ? text.slice(start, close.index) : ''
    if (!close || BLANK_LINE.test(code)) {
      // Not closed within its paragraph: the backticks are only marks.
      TICKS.lastIndex = start
      continue
    }
    podPushText(spans, text.slice(at, open.index))
    spans.push({ type: 'code', value: code.replace(CODE_BREAK, ' ') })
    at = close.index + close[0].length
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
  const escaped = escapeJoinedUncPaths(source)
  const blocks = podParseMarkdown(escaped)
  const only = blocks.length === 1 ? blocks[0] : undefined
  const span = only?.type === 'paragraph' && only.spans.length === 1 ? only.spans[0] : undefined
  return span?.type === 'text' && span.value === escaped ? plainBlocks(source) : blocks
}
