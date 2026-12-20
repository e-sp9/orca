// What a bot's reply sounds like read aloud: its Markdown reduced to the words a person would say
// (pod-speech-sentences.ts then cuts them for the voice). The reply is read by the same parser the
// chat draws it with (core/pod-markdown.ts), so code inside a quote or a list, a fence closed by a
// longer one, and a table without outer pipes are what the screen shows. Pure, so every rule is
// unit-tested; it runs on Hermes, so no Array#toSorted / #toReversed.
import { isQuietBotResult } from '../../../../src/shared/bot-quiet-result'
import { podParseMarkdown } from '../core/pod-markdown'
import type { PodMdBlock, PodMdSpan } from '../core/pod-markdown-model'
import { podSpansText } from '../core/pod-markdown-model'
import { speechJa } from '../locales/pod-speech-ja'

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
/** A web address in running text: balanced parentheses stay part of it, prose punctuation ends it. */
const URL_TEXT = /(?:https?:\/\/|www\.)(?:[^\s<>()（）「」『』、。]|\([^\s()<>]*\))+/gi
/** A path that may hold any letters (`/Users/me/資料/会議メモ.md`): it starts at a root or home. */
const ROOTED_PATH =
  /(^|[\s(（「『【、。:：])((?:~|\.{1,2})?\/[^\s/<>()（）「」『』【】、。,]+(?:\/[^\s/<>()（）「」『』【】、。,]*)*)/g
/** A relative path with any letters that ends in a known file type (`資料/会議メモ.md`). */
const NAMED_PATH =
  /(^|[\s(（「『【、。:：])([^\s/<>()（）「」『』【】、。,]+(?:\/[^\s/<>()（）「」『』【】、。,]+)+\.([A-Za-z0-9]{1,6}))(?![A-Za-z0-9])/g
/** Words that say the hex after them is a commit, so even one of letters alone (`deadbeef`) goes. */
const HASH_CONTEXT =
  /(?:コミット|ハッシュ|リビジョン|\b(?:commit|hash|sha1?|rev(?:ision)?|HEAD))\s*[:：#=]?\s*$/i
/** File types whose extension is dropped when a file is named aloud. */
const FILE_TYPES = new Set(
  'md mdx txt ts tsx mts cts js jsx mjs cjs json jsonc yaml yml toml html htm css scss py rb rs go kt kts java swift sh zsh bash ps1 sql csv tsv log lock png jpg jpeg gif svg webp pdf zip apk aab gguf wasm xml plist gradle env ini conf'.split(
    ' '
  )
)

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

function isPath(token: string): boolean {
  if (/^(?:[A-Za-z]:\\|\\\\)\S/.test(token)) {
    return true
  }
  if (
    !token.includes('/') ||
    token.includes('://') ||
    !WORDS.test(token) ||
    /^\d+(?:\/\d+)+$/.test(token)
  ) {
    return false
  }
  const slashes = token.split('/').length - 1
  return /^(?:~|\.{1,2})?\//.test(token) || slashes >= 2 || /\/[^/]*\.[A-Za-z]\w{0,5}$/.test(token)
}

/** A file named aloud: its own name without folders or a known extension. */
function fileName(token: string): string {
  const parts = token.replace(/[\\/]+$/, '').split(/[\\/]/)
  const last = parts[parts.length - 1] ?? ''
  const dot = last.lastIndexOf('.')
  const bare =
    dot > 0 && FILE_TYPES.has(last.slice(dot + 1).toLowerCase()) ? last.slice(0, dot) : last
  const words = bare.replace(/[-_.]+/g, ' ').trim()
  return /[A-Za-z\u3040-\u30ff\u4e00-\u9fff]/.test(words) ? words : speechJa.file
}

/** A path that runs into the words after it (`会議メモ.mdにあります`): the file, then those words. */
function spokenPath(path: string): string {
  const typed = /\.([A-Za-z0-9]{1,6})(?=[^A-Za-z0-9./]|$)/g
  for (let match = typed.exec(path); match; match = typed.exec(path)) {
    if (FILE_TYPES.has((match[1] ?? '').toLowerCase())) {
      const end = match.index + match[0].length
      return ` ${fileName(path.slice(0, end))} ${path.slice(end)}`
    }
  }
  return ` ${fileName(path)} `
}

/** One run of Latin letters, digits and path marks in running text. */
function spokenToken(token: string, before: Before): string {
  if (isHash(token) || isNamedHash(token, before)) {
    return ''
  }
  if (isPath(token)) {
    return ` ${fileName(token)} `
  }
  const dot = token.lastIndexOf('.')
  if (dot > 0 && dot < token.length - 1 && FILE_TYPES.has(token.slice(dot + 1).toLowerCase())) {
    return fileName(token)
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
  if (isPath(text)) {
    return fileName(text)
  }
  const plain = text.length <= 24 && !/[|&;<>$`{}()=\\[\]"']/.test(text)
  return plain && text.split(/\s+/).length <= 3 ? spokenToken(text, before) : speechJa.code
}

/** Plain text of a reply: web addresses, paths and hashes made sayable, tags and footnotes gone. */
function spokenText(text: string, before: Before): string {
  return text
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/<(?:https?|mailto):[^>\s]+>/gi, ` ${speechJa.link} `)
    .replace(URL_TEXT, ` ${speechJa.link} `)
    .replace(/<\/?[A-Za-z][^<>]*>/g, ' ')
    .replace(/\s*(?:->|=>|→|⇒|⟶)\s*/g, '、')
    .replace(/(?:[A-Za-z]:\\|\\\\)[^\s、。]+/g, (token) => ` ${fileName(token)} `)
    .replace(ROOTED_PATH, (_, lead: string, path: string) => `${lead}${spokenPath(path)}`)
    .replace(NAMED_PATH, (whole: string, lead: string, path: string, type: string) =>
      FILE_TYPES.has(type.toLowerCase()) ? `${lead}${spokenPath(path)}` : whole
    )
    .replace(/[A-Za-z0-9_.~/@+-]+/g, (token: string, offset: number, all: string) =>
      spokenToken(
        token,
        () => `${before()}${all.slice(Math.max(0, offset - CONTEXT_CHARS), offset)}`
      )
    )
}

/** A link reads its name; one that only shows its own address is "リンク". */
function spokenLink(span: Extract<PodMdSpan, { type: 'link' }>, before: Before): string {
  const name = podSpansText(span.children).trim()
  if (
    !name ||
    (span.target.kind === 'web' &&
      (name === span.target.url || /^(?:https?:\/\/|www\.|mailto:)/i.test(name)))
  ) {
    return ` ${speechJa.link} `
  }
  return spokenSpans(span.children, before)
}

function spokenSpans(spans: readonly PodMdSpan[], before: Before = () => ''): string {
  let out = ''
  for (const span of spans) {
    const said = out
    const context = () => `${before()}${said}`.slice(-CONTEXT_CHARS)
    switch (span.type) {
      case 'text':
        out += spokenText(span.value, context)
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

function readLines(reading: Reading, spans: readonly PodMdSpan[]): void {
  // Line for line with the words as written: a footnote's or a directive's line is left out whole.
  const written = podSpansText(spans).split('\n')
  spokenSpans(spans)
    .split('\n')
    .forEach((line, index) => {
      const source = (written[index] ?? '').trim()
      if (DEFINITION.test(source) || DIRECTIVE.test(source)) {
        return
      }
      const words = tidy(line)
      if (podSpeechHasWords(words)) {
        reading.out.push(withEnd(words))
      }
    })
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
  readBlocks(reading, podParseMarkdown(readable(markdown.replace(/\r\n?/g, '\n'))))
  return reading.out.join('\n')
}
