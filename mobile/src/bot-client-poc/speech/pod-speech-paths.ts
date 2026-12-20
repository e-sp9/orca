// Paths and file names in a reply, as said aloud: the file's own name, without its folders or a
// known extension. Part of pod-speech-text.ts; pure and unit-tested there.
import { speechJa } from '../locales/pod-speech-ja'

/** A path that may hold any letters (`/Users/me/資料/会議メモ.md`): it starts at a root or home. */
const ROOTED_PATH =
  /(^|[\s(（「『【、。:：])((?:~|\.{1,2})?\/[^\s/<>()（）「」『』【】、。,]+(?:\/[^\s/<>()（）「」『』【】、。,]*)*)/g
/** A relative path with any letters that ends in a known file type (`資料/会議メモ.md`): its first
 *  folder, then the rest. Where that folder starts is decided apart (folderStart). */
const NAMED_PATH =
  /(^|[\s(（「『【、。:：])([^\s/<>()（）「」『』【】、。,]+)((?:\/[^\s/<>()（）「」『』【】、。,]+)+\.([A-Za-z0-9]{1,6}))(?![A-Za-z0-9])/g
/** The two kinds of letters a folder is named in: Latin letters and digits, or kanji and katakana
 *  (prose has hiragana). */
const LATIN_LETTER = /[A-Za-z0-9_.~@+-]/
const KANJI_LETTER = /[0-9\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\u3005-\u3007\uff10-\uff19]/
/** File types whose extension is dropped when a file is named aloud. */
const FILE_TYPES = new Set(
  'md mdx txt ts tsx mts cts js jsx mjs cjs json jsonc yaml yml toml html htm css scss py rb rs go kt kts java swift sh zsh bash ps1 sql csv tsv log lock png jpg jpeg gif svg webp pdf zip apk aab gguf wasm xml plist gradle env ini conf'.split(
    ' '
  )
)

/** An extension dropped when its file is named aloud. */
export function podIsFileType(extension: string): boolean {
  return FILE_TYPES.has(extension.toLowerCase())
}

/** A token that is a path: a Windows one, or slashes around words that aren't a date or a ratio. */
export function podIsPath(token: string): boolean {
  if (/^(?:[A-Za-z]:\\|\\\\)\S/.test(token)) {
    return true
  }
  if (
    !token.includes('/') ||
    token.includes('://') ||
    !/[\p{L}\p{N}]/u.test(token) ||
    /^\d+(?:\/\d+)+$/.test(token)
  ) {
    return false
  }
  const slashes = token.split('/').length - 1
  return /^(?:~|\.{1,2})?\//.test(token) || slashes >= 2 || /\/[^/]*\.[A-Za-z]\w{0,5}$/.test(token)
}

/** A file named aloud: its own name without folders or a known extension. */
export function podFileName(token: string): string {
  const parts = token.replace(/[\\/]+$/, '').split(/[\\/]/)
  const last = parts[parts.length - 1] ?? ''
  const dot = last.lastIndexOf('.')
  const bare = dot > 0 && podIsFileType(last.slice(dot + 1)) ? last.slice(0, dot) : last
  const words = bare.replace(/[-_.]+/g, ' ').trim()
  return /[A-Za-z\u3040-\u30ff\u4e00-\u9fff]/.test(words) ? words : speechJa.file
}

/**
 * Where a relative path's first folder starts. Japanese runs into a path without a space
 * (`本番以外でのみsrc/server.ts`), so the folder is the whole run only when it is words of one kind
 * (`src`, `資料`); otherwise it is the last such word (`src`), and the words before it stay. With
 * none (`おしらせ/…`), the path starts at its first `/`.
 */
function folderStart(first: string): number {
  const latin = runStart(first, LATIN_LETTER)
  const kanji = runStart(first, KANJI_LETTER)
  return latin === 0 || kanji === 0 ? 0 : Math.min(latin, kanji)
}

/** Where the run of `letter` that ends `text` starts (its length when none does). */
function runStart(text: string, letter: RegExp): number {
  let start = text.length
  while (start > 0 && letter.test(text[start - 1] ?? '')) {
    start -= 1
  }
  return start
}

/** A path that runs into the words after it (`会議メモ.mdにあります`): the file, then those words. */
function spokenPath(path: string): string {
  const typed = /\.([A-Za-z0-9]{1,6})(?=[^A-Za-z0-9./]|$)/g
  for (let match = typed.exec(path); match; match = typed.exec(path)) {
    if (podIsFileType(match[1] ?? '')) {
      const end = match.index + match[0].length
      return ` ${podFileName(path.slice(0, end))} ${path.slice(end)}`
    }
  }
  return ` ${podFileName(path)} `
}

/** Windows, rooted and relative paths in running text, each said as its file. */
export function podSpokenPaths(text: string): string {
  return text
    .replace(/(?:[A-Za-z]:\\|\\\\)[^\s、。]+/g, (token) => ` ${podFileName(token)} `)
    .replace(ROOTED_PATH, (_, lead: string, path: string) => `${lead}${spokenPath(path)}`)
    .replace(
      NAMED_PATH,
      (whole: string, lead: string, first: string, rest: string, type: string) => {
        if (!podIsFileType(type)) {
          return whole
        }
        const start = folderStart(first)
        return `${lead}${first.slice(0, start)}${spokenPath(`${first.slice(start)}${rest}`)}`
      }
    )
}
