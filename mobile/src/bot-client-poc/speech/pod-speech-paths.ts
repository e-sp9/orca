// Paths and file names in a reply, as said aloud: the file's own name, without its folders or a
// known extension, and never without the words the path runs on from (a first part that may be
// the reply's own words is said too). Part of pod-speech-text.ts; pure and unit-tested there.
import { speechJa } from '../locales/pod-speech-ja'

/** A path that may hold any letters (`/Users/me/資料/会議メモ.md`): it starts at a root or home. */
const ROOTED_PATH =
  /(^|[\s(（「『【、。:：])((?:~|\.{1,2})?\/[^\s/<>()（）「」『』【】、。,]+(?:\/[^\s/<>()（）「」『』【】、。,]*)*)/g
/** A relative path with any letters that ends in a known file type (`資料/会議メモ.md`): what
 *  sets it apart before it, its first folder, then the rest. Whether that first part is a folder
 *  at all is decided apart (folderStart). */
const NAMED_PATH =
  /(^|[\s(（「『【、。:：])([^\s/<>()（）「」『』【】、。,]+)((?:\/[^\s/<>()（）「」『』【】、。,]+)+\.([A-Za-z0-9]{1,6}))(?![A-Za-z0-9])/g
/** Letters a Latin folder is named in. */
const LATIN_LETTER = /[A-Za-z0-9_.~@+-]/
/** A Japanese folder name of one kind of letters: kanji, or katakana (digits allowed in both). */
const JAPANESE_FOLDER =
  /^(?:[0-9\uff10-\uff19\u3400-\u4dbf\u4e00-\u9fff\u3005-\u3007]+|[0-9\uff10-\uff19\u30a0-\u30ff\uff66-\uff9f]+)$/
/** What sets a word apart in Japanese, which runs its words together: a space or an opening
 *  bracket. A line's start and 、。： aren't enough, since the reply's own words go on after them. */
const SET_APART = /^[\s(（「『【]$/
/** A path from the root right after the words before it (`承認後/Users/me/…`): a Latin folder
 *  between its first two slashes. */
const FROM_ROOT = /^\/[A-Za-z0-9_.~@+-]+\//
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
 * Where a relative path's first folder starts in `first`, everything before its first `/` back to
 * `lead`; `first.length` when none of it is a folder for sure, so it is all said. Japanese runs
 * into a path without a space, and nothing tells where its words end and a Japanese folder starts
 * (`承認後バックアップ/old.sql`), so only what is surely a folder goes:
 * - Latin letters before the `/`, alone (`src/server.ts`) or right after Japanese
 *   (`本番以外でのみsrc/server.ts`): the words before them stay.
 * - A Japanese folder of one kind of letters set apart by a space or a bracket
 *   (`承認後に バックアップ/old.sql`, `「資料/会議メモ.md」`).
 * Japanese right before a path from the root (`承認後/Users/me/…`) is never part of it.
 */
function folderStart(lead: string, first: string, rest: string): number {
  const latin = runStart(first, LATIN_LETTER)
  if (latin < first.length) {
    return latin
  }
  return SET_APART.test(lead) && JAPANESE_FOLDER.test(first) && !FROM_ROOT.test(rest)
    ? 0
    : first.length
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
        const start = folderStart(lead, first, rest)
        return `${lead}${first.slice(0, start)}${spokenPath(`${first.slice(start)}${rest}`)}`
      }
    )
}
