// What a bot's reply sounds like read aloud: its Markdown reduced to the words a person would say
// (pod-speech-sentences.ts then cuts them for the voice). Pure, so every rule is unit-tested; it runs
// on Hermes, so no Array#toSorted / #toReversed.
import { isQuietBotResult } from '../../../../src/shared/bot-quiet-result'
import { speechJa } from '../locales/pod-speech-ja'

const TABLE_ROWS = 8

const FENCE = /^(`{3,}|~{3,})/
const RULE = /^(?:[-*_][ \t]*){3,}$/
const TABLE_DIVIDER = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?$/
const DEFINITION = /^\[\^?[^\]]+\]:\s/
const DIRECTIVE = /^::[A-Za-z]/
const HEADING = /^#{1,6}\s+/
const QUOTE = /^(?:>\s?)+/
const LIST = /^(?:[-*+•]|\d{1,3}[.)])\s+/
const TASK = /^\[[ xX]\]\s+/
const WORDS = /[\p{L}\p{N}]/u
export const POD_SPEECH_MARKS = '。．！？!?…'
const ENDS = `${POD_SPEECH_MARKS}、`
export const POD_SPEECH_CLOSERS = '」』）)】〉》"\'”’'
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]|\u{FE0F}|\u{200D}/gu
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}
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

function isPath(token: string): boolean {
  if (/^(?:[A-Za-z]:\\|\\\\)\S/.test(token)) {
    return true
  }
  if (!token.includes('/') || token.includes('://') || /^\d+(?:\/\d+)+$/.test(token)) {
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

/** One run of Latin letters, digits and path marks in running text. */
function spokenToken(token: string): string {
  if (isHash(token)) {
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
function spokenCode(code: string): string {
  const text = code.trim()
  if (!text || isHash(text)) {
    return ''
  }
  if (/^(?:https?:\/\/|www\.)/i.test(text)) {
    return speechJa.link
  }
  if (isPath(text)) {
    return fileName(text)
  }
  const plain = text.length <= 24 && !/[|&;<>$`{}()=\\[\]"']/.test(text)
  return plain && text.split(/\s+/).length <= 3 ? spokenToken(text) : speechJa.code
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1] === 'x' || name[1] === 'X'
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[name.toLowerCase()] ?? ''
  })
}

/** One line's inline Markdown and the marks a voice can't say. */
export function podSpeechInline(line: string): string {
  let text = line.replace(
    /(`+)([^`]+?)\1/g,
    (_, _ticks: string, code: string) => ` ${spokenCode(code)} `
  )
  text = text
    .replace(/!\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<(?:https?|mailto):[^>\s]+>/gi, ` ${speechJa.link} `)
    .replace(/(?:https?:\/\/|www\.)[^\s<>()（）「」『』、。]+/gi, ` ${speechJa.link} `)
    .replace(/<\/?[A-Za-z][^<>]*>/g, ' ')
  text = decodeEntities(text)
    .replace(/\s*(?:->|=>|→|⇒|⟶)\s*/g, '、')
    .replace(/(?:[A-Za-z]:\\|\\\\)[^\s、。]+/g, (token) => ` ${fileName(token)} `)
    .replace(/[A-Za-z0-9_.~/@+-]+/g, spokenToken)
    .replace(/~~\S(?:.*?\S)?~~/g, ' ')
    .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(\S(?:[^*]*?\S)?)\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w])_(\S(?:[^_]*?\S)?)_(?!\w)/g, '$1$2')
    .replace(EMOJI, '')
    .replace(/[*#`|~^<>\\=]+/g, ' ')
  return text
    .replace(/[ \t\u3000]+/g, ' ')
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

function tableCells(line: string): string {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => podSpeechInline(cell))
    .filter(podSpeechHasWords)
    .join('、')
}

/**
 * A reply's words, one sentence-ending line per block: headings, list items, quotes and table rows
 * read as their text; code blocks become one short note; links read their names; URLs, paths,
 * hashes and Markdown marks drop. Empty for `NO_REPLY` and for a reply with nothing to say.
 */
export function podSpeechText(markdown: string): string {
  if (!markdown.trim() || isQuietBotResult(markdown)) {
    return ''
  }
  const out: string[] = []
  let fence: string | null = null
  let codeNoted = false
  let tableRows = 0
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (fence !== null) {
      if (line.startsWith(fence) && line.slice(fence.length).trim() === '') {
        fence = null
      }
      continue
    }
    const opened = FENCE.exec(line)
    if (opened) {
      fence = opened[1] ?? '```'
      if (!codeNoted) {
        out.push(speechJa.codeBlock)
        codeNoted = true
      }
      continue
    }
    if (!line) {
      tableRows = 0
      continue
    }
    if (RULE.test(line) || DEFINITION.test(line) || DIRECTIVE.test(line)) {
      continue
    }
    if (line.startsWith('|') || (line.includes('|') && TABLE_DIVIDER.test(line))) {
      if (TABLE_DIVIDER.test(line)) {
        continue
      }
      tableRows += 1
      if (tableRows === TABLE_ROWS + 1) {
        out.push(speechJa.tableRest)
      }
      const cells = tableRows <= TABLE_ROWS ? tableCells(line) : ''
      if (cells) {
        out.push(withEnd(cells))
      }
      continue
    }
    const words = podSpeechInline(
      line
        .replace(HEADING, '')
        .replace(/\s+#+$/, '')
        .replace(QUOTE, '')
        .replace(LIST, '')
        .replace(TASK, '')
    )
    if (podSpeechHasWords(words)) {
      out.push(withEnd(words))
    }
  }
  return out.join('\n')
}
