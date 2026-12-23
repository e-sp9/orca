// Paths and file names in a reply, as said aloud: the file's own name, without its folders or a
// known extension, and never without the words the path runs on from (a first part that may be
// the reply's own words is said too). Part of pod-speech-text.ts; pure and unit-tested there.
import { speechJa } from '../locales/pod-speech-ja'

/** A path that may hold any letters (`/Users/me/資料/会議メモ.md`): it starts at a root or home. */
const ROOTED_PATH =
  /(^|[\s(（「『【、。:：])((?:~|\.{1,2})?\/[^\s/<>()（）「」『』【】、。,]+(?:\/[^\s/<>()（）「」『』【】、。,]*)*)/g
/** A relative path with any letters that ends in a known file type (`資料/会議メモ.md`): what
 *  sets it apart before it, the words up to its first `/`, then the rest. Only the Latin letters
 *  that end those words are surely a folder (folderStart). */
const NAMED_PATH =
  /(^|[\s(（「『【、。:：])([^\s/<>()（）「」『』【】、。,]+)((?:\/[^\s/<>()（）「」『』【】、。,]+)+\.([A-Za-z0-9]{1,6}))(?![A-Za-z0-9])/g
/** Letters a Latin folder is named in. */
const LATIN_LETTER = /[A-Za-z0-9_.~@+-]/
const WINDOWS_PATH_RUN = /(?:[A-Za-z]:\\|\\\\)[^\s、。]+/g
const WINDOWS_ROOT = /[A-Za-z]:\\+|\\{2,}/g
const UNC_ROOT = uncRootPattern(2, 1)
const ESCAPED_UNC_ROOT = uncRootPattern(4, 2)
const WINDOWS_PROSE_MARK = /[！？．，：；（）「」『』【】〈〉《》［］｛｝・…]/
const JAPANESE_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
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
 * the space, bracket or line start before it; `first.length` when none of it is surely a folder,
 * so it is all said. Only Latin letters right before the `/` go, alone (`src/server.ts`) or after
 * Japanese (`本番以外でのみsrc/server.ts`). Japanese runs into a path without a space, and nothing
 * tells its words from a Japanese folder (`承認後バックアップ/old.sql`, `必ず 承認後/資料/会議メモ.md`
 * with a path from the root), so Japanese there is always said. A path in backquotes is code, read
 * whole as a path (pod-speech-text.ts).
 */
function folderStart(first: string): number {
  let start = first.length
  while (start > 0 && LATIN_LETTER.test(first[start - 1] ?? '')) {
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

function windowsExtensionEnd(name: string): number {
  const dots = /\.([A-Za-z0-9]*)/g
  let end = 0
  for (let match = dots.exec(name); match; match = dots.exec(name)) {
    const extension = match[1] ?? ''
    // Decimal dots in prose do not compete with the filename's extension.
    if (/^\d+$/.test(extension) && /\d/.test(name[match.index - 1] ?? '')) {
      continue
    }
    const next = name[dots.lastIndex] ?? ''
    if (!extension && (!next || next === '.')) {
      continue
    }
    end = match.index > 0 && podIsFileType(extension) ? dots.lastIndex : 0
  }
  return end
}

function spokenWindowsPath(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1)
  const end = windowsExtensionEnd(name)
  const next = name[end] ?? ''
  if (end > 0 && WINDOWS_PROSE_MARK.test(next)) {
    return ` ${podFileName(name.slice(0, end))}${name.slice(end)}`
  }
  if (end > 0 && JAPANESE_LETTER.test(next)) {
    return ` ${podFileName(name.slice(0, end))} ${name.slice(end)}`
  }
  return ` ${podFileName(path)} `
}

function uncRootPattern(prefix: number, maxSeparator: number): RegExp {
  const separator = String.raw`\\{1,${maxSeparator}}`
  const part = String.raw`[^\\/\s、。:*?"<>|]`
  return new RegExp(
    String.raw`\\{${prefix}}[\p{L}\p{N}_.-]+${separator}${part}+${separator}(?=${part})`,
    'uy'
  )
}

function isUncRoot(run: string, offset: number): boolean {
  const root = run.startsWith(String.raw`\\\\`, offset) ? ESCAPED_UNC_ROOT : UNC_ROOT
  root.lastIndex = offset
  return root.test(run)
}

function windowsPaths(run: string): string[] {
  const paths: string[] = []
  let start = 0
  for (const { 0: root, index } of run.matchAll(WINDOWS_ROOT)) {
    if (index === 0 || index + root.length === run.length) {
      continue
    }
    if (root.startsWith('\\')) {
      // A doubled separator inside a path is valid Markdown. Require a file before a new UNC root.
      const before = run.slice(run.lastIndexOf('\\', index - 1) + 1, index)
      const name = before.slice(before.lastIndexOf('/') + 1)
      const end = windowsExtensionEnd(name)
      const next = name[end] ?? ''
      if (
        end === 0 ||
        !next ||
        (!JAPANESE_LETTER.test(next) && !WINDOWS_PROSE_MARK.test(next)) ||
        !isUncRoot(run, index)
      ) {
        continue
      }
    }
    paths.push(run.slice(start, index))
    start = index
  }
  paths.push(run.slice(start))
  return paths
}

/** Keep adjacent UNC roots distinct through Markdown's backslash unescaping. */
export function escapeJoinedUncPaths(source: string): string {
  return source.replace(WINDOWS_PATH_RUN, (run) => {
    if (run.startsWith('\\\\') && !isUncRoot(run, 0)) {
      return run
    }
    const paths = windowsPaths(run)
    if (paths.length < 2) {
      return run
    }
    return paths.map((path) => (/^\\{2}(?!\\)/.test(path) ? `\\\\${path}` : path)).join('')
  })
}

/** Windows, rooted and relative paths in running text, each said as its file. */
export function podSpokenPaths(text: string): string {
  return text
    .replace(WINDOWS_PATH_RUN, (run) => windowsPaths(run).map(spokenWindowsPath).join(''))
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
