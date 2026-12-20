// A bot's Markdown read into the block tree PodChat draws (pod-markdown-model.ts). markdown-it,
// with its CJK plugin (the parser the official app reads chat with), does the reading: it never
// backtracks, so broken or huge input stays linear, and `**「鍵括弧」**です` closes in Japanese prose.
// Pure, so the rules are tested without a renderer.
import MarkdownIt from 'markdown-it'
import cjkFriendly from 'markdown-it-cjk-friendly'
import { endLinkifyUrlsAtProsePunctuation } from '../../components/markdown/parsing/markdown-linkify-prose-boundary'
import { podMediaTarget } from './pod-media'
import { POD_MEDIA_PATH_START, podSpansOf, type PodMdToken } from './pod-markdown-inline'
import { podHasUnsafeLinkChars } from './pod-markdown-link'
import { podLimitTableBlocks } from './pod-markdown-table-limit'
import type {
  PodMdAlign,
  PodMdBlock,
  PodMdHeadingLevel,
  PodMdListItem,
  PodMdSpan
} from './pod-markdown-model'

/** Replies over this length are shown as written. */
export const POD_MARKDOWN_MAX_CHARS = 40_000
/** Lists and quotes deeper than this draw at this depth (their words stay; the indent stops). */
export const POD_MARKDOWN_MAX_DEPTH = 6

/** Nesting this deep is near markdown-it's own limit (100), past which it drops the rest. */
const NESTING_FALLBACK = 90

// `breaks`: a single newline in a chat reply is a line break, as Orca's chat reads it.
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(cjkFriendly)
// Every target parses as a link (file: and item: included); podLinkTarget decides what a tap does.
markdown.validateLink = () => true
const normalizeLink = markdown.normalizeLink
markdown.normalizeLink = (href) => (podHasUnsafeLinkChars(href) ? '#' : normalizeLink(href))
const parseLinkDestination = markdown.helpers.parseLinkDestination
markdown.helpers.parseLinkDestination = (source, start, end) => {
  const parsed = parseLinkDestination(source, start, end)
  // An unbracketed local destination may include spaces. Leave titles and web URLs to markdown-it.
  if (parsed.ok && source[parsed.pos] === ' ' && POD_MEDIA_PATH_START.test(parsed.str)) {
    const rest = /^[^()\n\r<>"']+\)/.exec(source.slice(parsed.pos, Math.min(start + 8192, end)))
    if (rest) {
      const pos = parsed.pos + rest[0].length - 1
      const path = source.slice(start, pos).replaceAll(' ', '%20')
      if (!podHasUnsafeLinkChars(path) && podMediaTarget(path)) {
        return { ...parsed, str: path, pos }
      }
    }
  }
  // Markdown escapes can remove a backslash before normalizeLink sees the destination.
  if (
    parsed.ok &&
    source[start] === '<' &&
    POD_MEDIA_PATH_START.test(parsed.str) &&
    !podHasUnsafeLinkChars(parsed.str.replaceAll(' ', ''))
  ) {
    parsed.str = parsed.str.replaceAll(' ', '%20')
  } else if (parsed.ok && podHasUnsafeLinkChars(source.slice(start, parsed.pos))) {
    parsed.str = '#'
  }
  return parsed
}
// `report.md` and `README.md` are files, not web sites: only typed schemes become links.
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: true, fuzzyIP: false })
endLinkifyUrlsAtProsePunctuation(markdown.linkify)

podLimitTableBlocks(markdown)

function alignOf(token: PodMdToken): PodMdAlign {
  const align = /text-align:\s*(left|right|center)/.exec(token.attrGet('style') ?? '')?.[1]
  return align === 'left' || align === 'right' || align === 'center' ? align : null
}

type Frame =
  | { kind: 'blocks'; blocks: PodMdBlock[]; depth: number }
  | {
      kind: 'list'
      list: Extract<PodMdBlock, { type: 'list' }>
      blocks: PodMdBlock[]
      depth: number
    }
  | {
      kind: 'table'
      table: Extract<PodMdBlock, { type: 'table' }>
      row: PodMdSpan[][] | null
      head: boolean
    }
  | { kind: 'cell'; table: Extract<PodMdBlock, { type: 'table' }> }

const TASK = /^\[([ xX])\](?:\s+|$)/
const HEADING_LEVELS = [1, 2, 3, 4, 5, 6] as const

function readTask(item: PodMdListItem, source: string, spans: PodMdSpan[]): void {
  // Check the source before escapes are lost in the rendered spans.
  if (!TASK.test(source)) {
    return
  }
  const lead = spans[0]
  const marker = lead?.type === 'text' ? TASK.exec(lead.value) : null
  if (lead?.type === 'text' && marker) {
    item.checked = marker[1] !== ' '
    lead.value = lead.value.slice(marker[0].length)
  }
}

function headingLevel(tag: string): PodMdHeadingLevel {
  return HEADING_LEVELS[Number(tag.slice(1)) - 1] ?? 1
}

function toBlocks(tokens: readonly PodMdToken[]): PodMdBlock[] {
  const root: PodMdBlock[] = []
  const stack: Frame[] = [{ kind: 'blocks', blocks: root, depth: 0 }]
  const top = (): Frame => stack[stack.length - 1]!
  /** The blocks the next block joins (a list's open item, a quote, or the reply itself). */
  const target = (): { blocks: PodMdBlock[]; depth: number } => {
    const frame = top()
    return frame.kind === 'blocks' || frame.kind === 'list' ? frame : { blocks: root, depth: 0 }
  }
  let pending: { type: 'paragraph' } | { type: 'heading'; level: PodMdHeadingLevel } | null = null

  for (const token of tokens) {
    const frame = top()
    switch (token.type) {
      case 'pod_plain_table':
        target().blocks.push(plainParagraph(token.content))
        break
      case 'paragraph_open':
        pending = { type: 'paragraph' }
        break
      case 'heading_open':
        pending = { type: 'heading', level: headingLevel(token.tag) }
        break
      case 'inline': {
        const { spans } = podSpansOf(token.children ?? [], 0)
        if (frame.kind === 'cell') {
          const table = stack[stack.length - 2]
          if (table?.kind === 'table' && table.row) {
            table.row.push(spans)
          }
        } else if (pending?.type === 'heading') {
          target().blocks.push({ type: 'heading', level: pending.level, spans })
        } else {
          if (frame.kind === 'list' && frame.blocks.length === 0) {
            const item = frame.list.items.at(-1)
            if (item) {
              readTask(item, token.content, spans)
            }
          }
          target().blocks.push({ type: 'paragraph', spans })
        }
        pending = null
        break
      }
      case 'paragraph_close':
      case 'heading_close':
        pending = null
        break
      case 'blockquote_open': {
        const parent = target()
        if (parent.depth >= POD_MARKDOWN_MAX_DEPTH) {
          stack.push({ kind: 'blocks', blocks: parent.blocks, depth: parent.depth })
        } else {
          const quote: PodMdBlock = { type: 'quote', blocks: [] }
          parent.blocks.push(quote)
          stack.push({ kind: 'blocks', blocks: quote.blocks, depth: parent.depth + 1 })
        }
        break
      }
      case 'bullet_list_open':
      case 'ordered_list_open': {
        const parent = target()
        const startAttribute = token.attrGet('start') ?? '1'
        const start = /^\d+$/.test(startAttribute) ? Number(startAttribute) : 1
        const list: Extract<PodMdBlock, { type: 'list' }> = {
          type: 'list',
          ordered: token.type === 'ordered_list_open',
          start: Number.isSafeInteger(start) ? start : 1,
          items: []
        }
        if (parent.depth >= POD_MARKDOWN_MAX_DEPTH) {
          // Too deep to indent further: the items join the blocks they sit in.
          stack.push({ kind: 'blocks', blocks: parent.blocks, depth: parent.depth })
        } else {
          parent.blocks.push(list)
          stack.push({ kind: 'list', list, blocks: [], depth: parent.depth + 1 })
        }
        break
      }
      case 'list_item_open':
        if (frame.kind === 'list') {
          const item: PodMdListItem = { checked: null, blocks: [] }
          frame.list.items.push(item)
          frame.blocks = item.blocks
        }
        break
      case 'bullet_list_close':
      case 'ordered_list_close':
      case 'blockquote_close':
        if (stack.length > 1) {
          stack.pop()
        }
        break
      case 'fence':
      case 'code_block': {
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        target().blocks.push({
          type: 'code',
          lang: lang || null,
          value: token.content.replace(/\n$/, '')
        })
        break
      }
      case 'hr':
        target().blocks.push({ type: 'rule' })
        break
      case 'table_open': {
        const table: Extract<PodMdBlock, { type: 'table' }> = {
          type: 'table',
          align: [],
          head: [],
          rows: []
        }
        target().blocks.push(table)
        stack.push({ kind: 'table', table, row: null, head: false })
        break
      }
      case 'thead_open':
        if (frame.kind === 'table') {
          frame.head = true
        }
        break
      case 'tbody_open':
        if (frame.kind === 'table') {
          frame.head = false
        }
        break
      case 'tr_open':
        if (frame.kind === 'table') {
          frame.row = []
          if (frame.head) {
            frame.table.head = frame.row
          } else {
            frame.table.rows.push(frame.row)
          }
        }
        break
      case 'th_open':
      case 'td_open':
        if (frame.kind === 'table') {
          if (token.type === 'th_open') {
            frame.table.align.push(alignOf(token))
          }
          stack.push({ kind: 'cell', table: frame.table })
        }
        break
      case 'th_close':
      case 'td_close':
        if (frame.kind === 'cell') {
          stack.pop()
        }
        break
      case 'table_close':
        if (frame.kind === 'table') {
          stack.pop()
        }
        break
      default:
        break
    }
  }
  return root
}

function plainParagraph(value: string): PodMdBlock {
  return { type: 'paragraph', spans: [{ type: 'text', value }] }
}

export function podMarkdownEndsInCode(source: string): boolean {
  const tokens: PodMdToken[] = []
  const normalized = source.replace(/\r\n?/g, '\n').replaceAll('\0', '\uFFFD')
  markdown.block.parse(normalized, markdown, {}, tokens)
  while (tokens.at(-1)?.nesting === -1) {
    tokens.pop()
  }
  const last = tokens.at(-1)?.type
  return last === 'fence' || last === 'code_block'
}

/** The reply as blocks, or one plain paragraph when it exceeds the parsing budget. */
export function podParseMarkdown(source: string): PodMdBlock[] {
  if (source.length > POD_MARKDOWN_MAX_CHARS) {
    return [plainParagraph(source)]
  }
  const tokens = markdown.parse(source, {})
  // Past markdown-it's nesting limit the parser stops reading: show such a reply as written.
  if (tokens.some((token) => token.level >= NESTING_FALLBACK)) {
    return [plainParagraph(source)]
  }
  return toBlocks(tokens)
}
