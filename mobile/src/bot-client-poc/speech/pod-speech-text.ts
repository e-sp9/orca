// What a bot's reply sounds like read aloud: its Markdown reduced to the words a person would say
// (pod-speech-sentences.ts then cuts them for the voice). The reply is read by the same parser the
// chat draws it with (core/pod-markdown.ts), so code inside a quote or a list, a fence closed by a
// longer one, and a table without outer pipes are what the screen shows. Pure, so every rule is
// unit-tested; it runs on Hermes, so no Array#toSorted / #toReversed.
import { isQuietBotResult } from '../../../../src/shared/bot-quiet-result'
import type { PodMdBlock, PodMdSpan } from '../core/pod-markdown-model'
import { podSpansText } from '../core/pod-markdown-model'
import { speechJa } from '../locales/pod-speech-ja'
import { podFileName, podIsFileType, podIsPath, podSpokenPaths } from './pod-speech-paths'
import { podSpeechBlocks } from './pod-speech-plain'

const TABLE_ROWS = 8
/** More than a reading ever says (POD_SPEECH_MAX_SENTENCES sentences); the parser's own budget is
 *  larger, past which it would hand the reply back unparsed. */
const SOURCE_CHARS = 20_000

const DEFINITION = /^\[\^?[^\]]+\]:\s/
const DIRECTIVE = /^::[A-Za-z]/
const WORDS = /[\p{L}\p{N}]/u
export const POD_SPEECH_MARKS = '。．！？!?…'
const ENDS = `${POD_SPEECH_MARKS}、`
export const POD_SPEECH_CLOSERS = '」』）)】〉》"\'”’'
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]|\u{FE0F}|\u{200D}/gu
/** A web address in running text: balanced parentheses (two deep) stay part of it, prose
 *  punctuation ends it. */
const URL_TEXT =
  /(?:https?:\/\/|www\.)(?:[^\s<>()（）「」『』、。]|\((?:[^\s()<>]|\([^\s()<>]*\))*\))+/gi
/** Marks that carry an address on: its path, query or fragment. */
const ADDRESS_GOES_ON = /[/?&#=]/
/** What ends an address in running text: a space, Japanese punctuation and brackets, `<` or `>`. */
const ADDRESS_STOP = /[\s。、！？「」『』（）【】<>]/
/** Prose punctuation that ends a sentence right after an address, not part of it. */
const ADDRESS_END = /[.:?!,;]+$/
/** Words that say the hex after them is a commit, so even one of letters alone (`deadbeef`) goes. */
const HASH_CONTEXT =
  /(?:コミット|ハッシュ|リビジョン|\b(?:commit|hash|sha1?|rev(?:ision)?|HEAD))\s*[:：#=]?\s*$/i
export function podSpeechHasWords(text: string): boolean {
  return WORDS.test(text)
}

function isHash(token: string): boolean {
  return (
    (/^[0-9a-f]{7,40}$/i.test(token) && /\d/.test(token) && /[a-f]/i.test(token)) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)
  )
}

/** The words just before a token, read only for a token that may need them. */
type Before = () => string
const CONTEXT_CHARS = 24

/** Hex of letters alone (`deadbeef`, `defaced`) is a commit only where the words before say so. */
function isNamedHash(token: string, before: Before): boolean {
  return /^[a-f]{7,40}$/i.test(token) && HASH_CONTEXT.test(before())
}

/** One run of Latin letters, digits and path marks in running text. */
function spokenToken(token: string, before: Before): string {
  if (isHash(token) || isNamedHash(token, before)) {
    return ''
  }
  if (podIsPath(token)) {
    return ` ${podFileName(token)} `
  }
  const dot = token.lastIndexOf('.')
  if (dot > 0 && dot < token.length - 1 && podIsFileType(token.slice(dot + 1))) {
    return podFileName(token)
  }
  return token
}

/** An inline code span: a short word stays, a path is its file, a hash goes, a command is "コード". */
function spokenCode(code: string, before: Before): string {
  const text = code.trim()
  if (!text || isHash(text) || isNamedHash(text, before)) {
    return ''
  }
  if (/^(?:https?:\/\/|www\.)/i.test(text)) {
    return speechJa.link
  }
  if (podIsPath(text)) {
    return podFileName(text)
  }
  const plain = text.length <= 24 && !/[|&;<>$`{}()=\\[\]"']/.test(text)
  return plain && text.split(/\s+/).length <= 3 ? spokenToken(text, before) : speechJa.code
}

/** Plain text of a reply: web addresses, paths and hashes made sayable, tags and footnotes gone. */
function spokenText(text: string, before: Before): string {
  const words = text
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/<(?:https?|mailto):[^>\s]+>/gi, ` ${speechJa.link} `)
    .replace(URL_TEXT, ` ${speechJa.link} `)
    .replace(/<\/?[A-Za-z][^<>]*>/g, ' ')
    .replace(/\s*(?:->|=>|→|⇒|⟶)\s*/g, '、')
  return podSpokenPaths(words).replace(
    /[A-Za-z0-9_.~/@+-]+/g,
    (token: string, offset: number, all: string) =>
      spokenToken(
        token,
        () => `${before()}${all.slice(Math.max(0, offset - CONTEXT_CHARS), offset)}`
      )
  )
}

type Link = Extract<PodMdSpan, { type: 'link' }>

/** A link that shows only its own address. */
function isAddress(span: Link): boolean {
  const name = podSpansText(span.children).trim()
  return (
    span.target.kind === 'web' &&
    (name === span.target.url || /^(?:https?:\/\/|www\.|mailto:)/i.test(name))
  )
}

/**
 * The text after an address linkify found, without what is left of that address. Linkify ends a
 * bare address at a nested `)` (`…/foo_(bar(baz))?user=田中2号&token=abc`), leaving a `(` of it
 * open as written: the text goes on with the address until that `(` closes, and further only where
 * a path, query or fragment mark comes right after, up to a space, Japanese punctuation or a `)` it
 * never opened, whatever letters it is in. Japanese right after the closed address (`…(baz))を見て`)
 * and a `)` after one with nothing open (`(https://example.com)NGなら中止。`) are the reply's own.
 */
function afterAddress(address: string, text: string): string {
  let open = 0
  for (const mark of address) {
    open = Math.max(0, open + bracketStep(mark))
  }
  let end = 0
  // Up to a space, Japanese punctuation or a `)` the address never opened; with `closing`, only
  // until what it left open is closed.
  const take = (closing: boolean) => {
    while (end < text.length) {
      const mark = text[end] ?? ''
      if (ADDRESS_STOP.test(mark) || (mark === ')' && open === 0)) {
        return
      }
      open += bracketStep(mark)
      end += 1
      if (closing && open === 0) {
        return
      }
    }
  }
  if (open > 0) {
    take(true)
  }
  if (open === 0 && ADDRESS_GOES_ON.test(text[end] ?? '')) {
    take(false)
  }
  return text.slice(text.slice(0, end).replace(ADDRESS_END, '').length)
}

function bracketStep(mark: string): number {
  return mark === '(' ? 1 : mark === ')' ? -1 : 0
}

/** A link reads its name; one that only shows its own address is "リンク". */
function spokenLink(span: Link, before: Before): string {
  if (!podSpansText(span.children).trim() || isAddress(span)) {
    return ` ${speechJa.link} `
  }
  return spokenSpans(span.children, before)
}

function spokenSpans(spans: readonly PodMdSpan[], before: Before = () => ''): string {
  let out = ''
  let address: string | null = null
  for (const span of spans) {
    const said = out
    const context = () => `${before()}${said}`.slice(-CONTEXT_CHARS)
    const followsAddress = address
    // Only linkify ends an address early; `<…>` and `[…](…)` end where they are closed.
    address =
      span.type === 'link' && span.linkified === true && isAddress(span)
        ? podSpansText(span.children)
        : null
    switch (span.type) {
      case 'text':
        // The rest of an address the link before it ended early goes with it.
        out += spokenText(
          followsAddress === null ? span.value : afterAddress(followsAddress, span.value),
          context
        )
        break
      case 'code':
        out += ` ${spokenCode(span.value, context)} `
        break
      case 'strong':
      case 'em':
        out += spokenSpans(span.children, context)
        break
      case 'link':
        out += spokenLink(span, context)
        break
      case 'del':
      case 'caret':
        out += ' '
        break
    }
  }
  return out
}

/** What a voice can't say, and the spaces PodChat's Japanese never has, taken out of one line. */
function tidy(line: string): string {
  return line
    .replace(EMOJI, '')
    .replace(/[*#`|~^<>\\=]+/g, ' ')
    .replace(/[ \t\u3000\u00a0]+/g, ' ')
    .replace(/([^\x20-\x7e]) (?=[^\x20-\x7e])/g, '$1')
    .replace(/ ([、。！？」』）])/g, '$1')
    .replace(/([「『（]) /g, '$1')
    .replace(new RegExp(`(?:${speechJa.link}\\s*){2,}`, 'g'), `${speechJa.link} `)
    .trim()
}

/** A sentence that ends as one: 。 unless it already ends in a mark (or a mark inside closing brackets). */
function withEnd(sentence: string): string {
  let end = sentence.length
  while (end > 0 && POD_SPEECH_CLOSERS.includes(sentence[end - 1] ?? '')) {
    end -= 1
  }
  return end > 0 && ENDS.includes(sentence[end - 1] ?? '') ? sentence : `${sentence}。`
}

type Reading = { out: string[]; codeNoted: boolean }

/** The spans of each written line: a span across a line break (a struck-out passage, bold) is cut
 *  in two, so no line moves when what it holds is left unsaid. */
function spanLines(spans: readonly PodMdSpan[]): PodMdSpan[][] {
  const lines: PodMdSpan[][] = [[]]
  const add = (span: PodMdSpan) => {
    lines[lines.length - 1]?.push(span)
  }
  for (const span of spans) {
    switch (span.type) {
      case 'text':
      case 'code':
        span.value.split('\n').forEach((value, index) => {
          if (index > 0) {
            lines.push([])
          }
          if (value) {
            add({ ...span, value })
          }
        })
        break
      case 'caret':
        add(span)
        break
      case 'strong':
      case 'em':
      case 'del':
      case 'link':
        spanLines(span.children).forEach((children, index) => {
          if (index > 0) {
            lines.push([])
          }
          if (children.length > 0) {
            add({ ...span, children })
          }
        })
    }
  }
  return lines
}

function readLines(reading: Reading, spans: readonly PodMdSpan[]): void {
  // Line by line as written: a footnote's or a directive's line is left out whole, judged by its
  // own words before any are read.
  for (const line of spanLines(spans)) {
    const source = podSpansText(line).trim()
    if (DEFINITION.test(source) || DIRECTIVE.test(source)) {
      continue
    }
    const words = tidy(spokenSpans(line))
    if (podSpeechHasWords(words)) {
      reading.out.push(withEnd(words))
    }
  }
}

function readBlocks(reading: Reading, blocks: readonly PodMdBlock[]): void {
  for (const block of blocks) {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        readLines(reading, block.spans)
        break
      case 'quote':
        readBlocks(reading, block.blocks)
        break
      case 'list':
        for (const item of block.items) {
          readBlocks(reading, item.blocks)
        }
        break
      case 'code':
        if (!reading.codeNoted) {
          reading.out.push(speechJa.codeBlock)
          reading.codeNoted = true
        }
        break
      case 'table': {
        const rows = block.head.length > 0 ? [block.head, ...block.rows] : block.rows
        rows.slice(0, TABLE_ROWS).forEach((row) => {
          const cells = row
            .map((cell) => tidy(spokenSpans(cell).replace(/\n/g, ' ')))
            .filter(podSpeechHasWords)
            .join('、')
          if (cells) {
            reading.out.push(withEnd(cells))
          }
        })
        if (rows.length > TABLE_ROWS) {
          reading.out.push(speechJa.tableRest)
        }
        break
      }
      case 'rule':
        break
    }
  }
}

/** The reply cut to SOURCE_CHARS at a line's end. */
function readable(markdown: string): string {
  if (markdown.length <= SOURCE_CHARS) {
    return markdown
  }
  const cut = markdown.lastIndexOf('\n', SOURCE_CHARS)
  return markdown.slice(0, cut > 0 ? cut : SOURCE_CHARS)
}

/**
 * A reply's words, one sentence-ending line per block: headings, list items, quotes and table rows
 * read as their text; code blocks (in a quote or a list too) become one short note; links read
 * their names; URLs, paths, hashes and Markdown marks drop. Empty for `NO_REPLY` and for a reply
 * with nothing to say.
 */
export function podSpeechText(markdown: string): string {
  if (!markdown.trim() || isQuietBotResult(markdown)) {
    return ''
  }
  const reading: Reading = { out: [], codeNoted: false }
  readBlocks(reading, podSpeechBlocks(readable(markdown.replace(/\r\n?/g, '\n'))))
  return reading.out.join('\n')
}
