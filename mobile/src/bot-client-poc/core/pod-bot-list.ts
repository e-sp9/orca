// The talk list's rules, kept pure so they are tested without a renderer: Needs you totals, the
// three pinned bots, the "要確認" and "実行中" filters, search, and each bot's original geometric
// glyph.
import type { PodBot, PodGlyph, PodGlyphShape, PodThread } from './pod-chat-model'
import { podValidTime } from './pod-time'

export const POD_PINNED_MAX = 3

export type PodListFilter = 'all' | 'needs-you' | 'working'

const GLYPH_SHAPES: readonly [PodGlyphShape, ...PodGlyphShape[]] = [
  'circle',
  'squircle',
  'hex',
  'diamond',
  'clover',
  'arch',
  'tri',
  'pill',
  'drop'
]

// Clear, bright colours that stand off both canvases (2:1 or more on white and on the Dark
// charcoal), so no palette glyph turns muddy in Light or heavy in Dark.
export const POD_GLYPH_PALETTE: readonly [string, ...string[]] = [
  '#7C5CFC',
  '#FF7A1A',
  '#1E88FF',
  '#22B573',
  '#F04452',
  '#14B8A6',
  '#EC4899',
  '#F2A100',
  '#06AEDD'
]

function stableHash(value: string): number {
  // FNV-1a: stable across platforms and runs, so a bot keeps its glyph.
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** One bot's glyph on its own (no spread); lists use podGlyphAssignments. */
export function podGlyphFor(bot: Pick<PodBot, 'id' | 'avatarColor'>): PodGlyph {
  const hash = stableHash(bot.id)
  const shape = GLYPH_SHAPES[hash % GLYPH_SHAPES.length] ?? 'circle'
  const color =
    bot.avatarColor && HEX_COLOR.test(bot.avatarColor)
      ? bot.avatarColor
      : (POD_GLYPH_PALETTE[(hash >>> 8) % POD_GLYPH_PALETTE.length] ?? POD_GLYPH_PALETTE[0])
  return { shape, color }
}

/** Least used first, then nearest to the bot's own hash pick: a stable spread with no early repeats. */
function spreadPick<T>(choices: readonly [T, ...T[]], used: Map<T, number>, preferred: number): T {
  let best: T = choices[0]
  let bestScore = Number.POSITIVE_INFINITY
  choices.forEach((choice, index) => {
    const distance = (index - preferred + choices.length) % choices.length
    const score = (used.get(choice) ?? 0) * choices.length + distance
    if (score < bestScore) {
      best = choice
      bestScore = score
    }
  })
  used.set(best, (used.get(best) ?? 0) + 1)
  return best
}

/**
 * Every bot's glyph, spread so no shape (or palette colour) repeats until all have been used. Bots are
 * taken oldest first (then by id), so adding a bot leaves the glyphs of the ones before it alone.
 */
export function podGlyphAssignments(
  bots: readonly Pick<PodBot, 'id' | 'avatarColor' | 'createdAt'>[]
): Map<string, PodGlyph> {
  const ordered = [...bots].sort(
    (a, b) =>
      (a.createdAt ?? Number.POSITIVE_INFINITY) - (b.createdAt ?? Number.POSITIVE_INFINITY) ||
      a.id.localeCompare(b.id)
  )
  const shapes = new Map<PodGlyphShape, number>()
  const colors = new Map<string, number>()
  const glyphs = new Map<string, PodGlyph>()
  for (const bot of ordered) {
    const hash = stableHash(bot.id)
    const shape = spreadPick(GLYPH_SHAPES, shapes, hash % GLYPH_SHAPES.length)
    const color =
      bot.avatarColor && HEX_COLOR.test(bot.avatarColor)
        ? bot.avatarColor
        : spreadPick(POD_GLYPH_PALETTE, colors, (hash >>> 8) % POD_GLYPH_PALETTE.length)
    glyphs.set(bot.id, { shape, color })
  }
  return glyphs
}

export function podNeedsYouTotal(bots: readonly Pick<PodBot, 'needsYou'>[]): number {
  return bots.reduce((sum, bot) => sum + Math.max(0, Math.floor(bot.needsYou)), 0)
}

export function podWorkingTotal(bots: readonly Pick<PodBot, 'working'>[]): number {
  return bots.filter((bot) => bot.working).length
}

export function podNeedsYouInOtherChats(
  counts: ReadonlyMap<string, number> | null,
  openItemsChatId: string | null
): number {
  let total = 0
  for (const [chatId, count] of counts ?? []) {
    if (chatId !== openItemsChatId) {
      total += count
    }
  }
  return total
}

export function podNeedsYouElsewhere(
  bots: readonly Pick<PodBot, 'id' | 'needsYou'>[],
  openBotId: string | null,
  otherChats: number
): number {
  return podNeedsYouTotal(bots.filter((bot) => bot.id !== openBotId)) + otherChats
}

export function podSelectedBot(
  bots: readonly PodBot[],
  selectedBotId: string | null,
  fallback: PodBot | null
): PodBot | null {
  return bots.find((bot) => bot.id === selectedBotId) ?? fallback
}

export function podShowsBotList(sidebarOpen: boolean, bot: PodBot | null): boolean {
  return sidebarOpen || bot === null
}

/** Newest activity first; a bot with no recorded activity sorts last, then by name. */
export function comparePodBots(a: PodBot, b: PodBot): number {
  const activity = (b.lastActiveAt ?? -1) - (a.lastActiveAt ?? -1)
  return activity !== 0 ? activity : a.name.localeCompare(b.name)
}

/** The pinned row: the person's pins in their order, topped up with the most recent bots. */
export function podPinnedBots(bots: readonly PodBot[], pinnedIds: readonly string[]): PodBot[] {
  const byId = new Map(bots.map((bot) => [bot.id, bot]))
  const pinned: PodBot[] = []
  for (const id of pinnedIds) {
    const bot = byId.get(id)
    if (bot && !pinned.includes(bot) && pinned.length < POD_PINNED_MAX) {
      pinned.push(bot)
    }
  }
  if (pinned.length < POD_PINNED_MAX) {
    for (const bot of [...bots].sort(comparePodBots)) {
      if (pinned.length >= POD_PINNED_MAX) {
        break
      }
      if (!pinned.includes(bot)) {
        pinned.push(bot)
      }
    }
  }
  return pinned
}

/** Pins or unpins a bot; a fourth pin drops the oldest so the row stays three wide. */
export function togglePodPin(pinnedIds: readonly string[], botId: string): string[] {
  if (pinnedIds.includes(botId)) {
    return pinnedIds.filter((id) => id !== botId)
  }
  return [...pinnedIds, botId].slice(-POD_PINNED_MAX)
}

function normalizeQuery(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase()
}

export function podBotMatches(bot: PodBot, query: string): boolean {
  const needle = normalizeQuery(query)
  if (needle.length === 0) {
    return true
  }
  return [bot.name, bot.preview ?? ''].some((text) => normalizeQuery(text).includes(needle))
}

/**
 * The compact list under the pinned row. Plain "すべて" leaves the pinned bots out (they are on
 * screen already); search, "要確認" and "実行中" look across every bot. "要確認" puts the most
 * waiting first. `flat` lists every bot with no pinned row above (the search screen).
 */
export function podListedBots(
  bots: readonly PodBot[],
  options: { filter: PodListFilter; query: string; pinned: readonly PodBot[]; flat?: boolean }
): PodBot[] {
  const searching = normalizeQuery(options.query).length > 0
  const pinnedIds = new Set(options.pinned.map((bot) => bot.id))
  const matching = bots.filter((bot) => podBotMatches(bot, options.query))
  if (options.filter === 'needs-you') {
    return matching
      .filter((bot) => bot.needsYou > 0)
      .sort((a, b) => b.needsYou - a.needsYou || comparePodBots(a, b))
  }
  if (options.filter === 'working') {
    return matching.filter((bot) => bot.working).sort(comparePodBots)
  }
  return matching
    .filter((bot) => searching || options.flat === true || !pinnedIds.has(bot.id))
    .sort(comparePodBots)
}

/** Home first, then waiting on the person, replying, newest; closed last (the host's own order). */
export function orderPodThreads(threads: readonly PodThread[]): PodThread[] {
  const rank = (thread: PodThread): number =>
    thread.closed
      ? 4
      : thread.home
        ? 0
        : thread.live === 'needs-you'
          ? 1
          : thread.live === 'replying'
            ? 2
            : 3
  return [...threads].sort(
    (a, b) => rank(a) - rank(b) || b.lastActiveAt - a.lastActiveAt || a.title.localeCompare(b.title)
  )
}

/** "HH:MM" today, "昨日", or "M/D" — the list's compact time. */
export function podRelativeTime(at: number | null, now: number): string {
  const valid = podValidTime(at)
  const nowValid = podValidTime(now)
  if (valid === null || valid <= 0 || nowValid === null) {
    return ''
  }
  const when = new Date(valid)
  const today = new Date(nowValid)
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  if (sameDay(when, today)) {
    return `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
  }
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(when, yesterday)) {
    return '昨日'
  }
  return `${when.getMonth() + 1}/${when.getDate()}`
}
