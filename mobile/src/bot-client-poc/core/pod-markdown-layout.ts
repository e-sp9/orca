// What the renderer needs around the tree: a caret for a reply still arriving (and its open marks
// closed), a card's single run of spans, which replies need the full width, a list row's plain
// line, and table column widths.
import remend, { isWithinCodeBlock } from 'remend'
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import { podPushText, podSpansText, type PodMdBlock, type PodMdSpan } from './pod-markdown-model'

/** The blocks with a caret after their last words, for a reply still being written. */
export function podWithCaret(blocks: readonly PodMdBlock[]): PodMdBlock[] {
  const copy = [...blocks]
  const last = copy[copy.length - 1]
  if (last?.type === 'paragraph' || last?.type === 'heading') {
    copy[copy.length - 1] = { ...last, spans: [...last.spans, { type: 'caret' }] }
  } else if (last?.type === 'quote') {
    copy[copy.length - 1] = { ...last, blocks: podWithCaret(last.blocks) }
  } else if (last?.type === 'list' && last.items.length > 0) {
    const items = [...last.items]
    const item = items[items.length - 1]!
    items[items.length - 1] = { ...item, blocks: podWithCaret(item.blocks) }
    copy[copy.length - 1] = { ...last, items }
  } else {
    copy.push({ type: 'paragraph', spans: [{ type: 'caret' }] })
  }
  return copy
}

/** The blocks as one run of spans, for a card's single line of text (a question, a choice): lines
 *  where blocks were, list items marked `・` or `1.`, code and table cells as their words. */
export function podInlineSpans(blocks: readonly PodMdBlock[]): PodMdSpan[] {
  const out: PodMdSpan[] = []
  const line = (spans: readonly PodMdSpan[]): void => {
    if (out.length > 0) {
      podPushText(out, '\n')
    }
    for (const span of spans) {
      if (span.type === 'text') {
        podPushText(out, span.value)
      } else {
        out.push(span)
      }
    }
  }
  const walk = (list: readonly PodMdBlock[]): void => {
    for (const block of list) {
      switch (block.type) {
        case 'paragraph':
        case 'heading':
          line(block.spans)
          break
        case 'quote':
          walk(block.blocks)
          break
        case 'list':
          block.items.forEach((item, index) => {
            const mark = block.ordered ? `${block.start + index}. ` : '・'
            const [first, ...rest] = item.blocks
            line([
              { type: 'text', value: mark },
              ...(first?.type === 'paragraph' || first?.type === 'heading' ? first.spans : [])
            ])
            walk(first?.type === 'paragraph' || first?.type === 'heading' ? rest : item.blocks)
          })
          break
        case 'code':
          line([{ type: 'code', value: block.value }])
          break
        case 'table':
          for (const row of [block.head, ...block.rows]) {
            line([{ type: 'text', value: row.map(podSpansText).join(' / ') }])
          }
          break
        case 'rule':
          break
      }
    }
  }
  walk(blocks)
  return out
}

/** A code block or table needs the bubble's full width to scroll inside it. */
export function podMarkdownIsWide(blocks: readonly PodMdBlock[]): boolean {
  return blocks.some(
    (block) =>
      block.type === 'code' ||
      block.type === 'table' ||
      (block.type === 'quote' && podMarkdownIsWide(block.blocks)) ||
      (block.type === 'list' && block.items.some((item) => podMarkdownIsWide(item.blocks)))
  )
}

/** A reply still arriving, with the markup its last paragraph leaves open closed (`**太字` →
 *  `**太字**`, `[words](ht` → `words`), so raw marks don't flash while it streams. Only the last
 *  paragraph: a lone `*` said earlier is no opener. An open code fence already reads to the end. */
export function podCloseStreamingTail(text: string): string {
  if (isWithinCodeBlock(text, text.length)) {
    return text
  }
  const cut = text.lastIndexOf('\n\n')
  const start = cut === -1 ? 0 : cut + 2
  const tail = text.slice(start)
  const closed = remend(tail, { linkMode: 'text-only', katex: false, inlineKatex: false })
  return closed === tail ? text : text.slice(0, start) + closed
}

/** A list row's one muted line: the last message with its Markdown marks dropped. */
export function podPreviewLine(text: string | null): string | null {
  if (text === null) {
    return null
  }
  const plain = botChatPreviewText(text)
  return plain || null
}

const CELL_MIN = 64
const CELL_MAX = 240
/** The horizontal padding and hairline a table cell adds to its text. */
export const POD_TABLE_CELL_CHROME = 25
/** The table's own border, left and right. */
const POD_TABLE_BORDER = 2

/** One width per column, sized to its widest cell at 14px (CJK draws about twice a Latin glyph). */
export function podTableColumnWidths(rows: readonly string[][]): number[] {
  const columns = Math.max(0, ...rows.map((row) => row.length))
  return Array.from({ length: columns }, (_, column) => {
    let widest = 0
    for (const row of rows) {
      let width = 0
      for (const char of row[column] ?? '') {
        width += char.codePointAt(0)! >= 0x2e80 ? 14.5 : 8
      }
      widest = Math.max(widest, width)
    }
    return Math.round(Math.min(CELL_MAX, Math.max(CELL_MIN, widest + POD_TABLE_CELL_CHROME)))
  })
}

/** The columns fitted to `room` (the table's width, border included): a table that fits spreads to
 *  fill it; one a little too wide shrinks its wider columns (their words wrap) down to the minimum;
 *  one wider still keeps its widths and scrolls sideways. */
export function podFitTableColumns(widths: readonly number[], room: number): number[] {
  const sum = (list: readonly number[]) => list.reduce((total, width) => total + width, 0)
  const total = sum(widths)
  const inside = room - POD_TABLE_BORDER
  if (total <= 0 || inside <= 0 || inside === total) {
    return [...widths]
  }
  let fitted: number[]
  if (inside > total) {
    fitted = widths.map((width) => Math.floor((width * inside) / total))
  } else {
    const excess = total - inside
    const slack = widths.map((width) => Math.max(0, width - CELL_MIN))
    const shrinkable = sum(slack)
    if (shrinkable < excess) {
      return [...widths]
    }
    fitted = widths.map(
      (width, column) => width - Math.ceil((slack[column]! * excess) / shrinkable)
    )
  }
  fitted[fitted.length - 1]! += inside - sum(fitted)
  return fitted
}
