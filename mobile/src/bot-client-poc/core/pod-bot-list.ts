// The talk list's rules, kept pure so they are tested without a renderer: Needs you totals, the
// pinned stage (only what the person pinned), the "要確認" and "実行中" filters (a bot replying or
// with a worker at work) and search. Each
// bot's shape and colour are handed out in pod-shapes; groups are in pod-bot-groups.
import type { PodBot, PodThread } from './pod-chat-model'
import { podMoved } from './pod-dnd'
import { podValidTime } from './pod-time'
import { podBotBusy } from './pod-workers'

/** Three rows of three on the stage; a tenth pin is refused. */
export const POD_PINNED_MAX = 9

export type PodListFilter = 'all' | 'needs-you' | 'working'

export function podNeedsYouTotal(bots: readonly Pick<PodBot, 'needsYou'>[]): number {
  return bots.reduce((sum, bot) => sum + Math.max(0, Math.floor(bot.needsYou)), 0)
}

/** The bots at work, each once: a chat replying, a worker at work, or both. */
export function podWorkingTotal(
  bots: readonly Pick<PodBot, 'working' | 'runningWorkerCount'>[]
): number {
  return bots.filter(podBotBusy).length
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

/**
 * The pinned stage: the bots the person pinned, in their order, and no others. A pin of a bot the
 * host no longer lists is skipped.
 */
export function podPinnedBots(bots: readonly PodBot[], pinnedIds: readonly string[]): PodBot[] {
  const byId = new Map(bots.map((bot) => [bot.id, bot]))
  const pinned: PodBot[] = []
  for (const id of pinnedIds) {
    const bot = byId.get(id)
    if (bot && !pinned.includes(bot) && pinned.length < POD_PINNED_MAX) {
      pinned.push(bot)
    }
  }
  return pinned
}

/** The chat a wide screen opens on its own: the first pinned bot, else the most recent one. */
export function podDefaultBot(bots: readonly PodBot[], pinned: readonly PodBot[]): PodBot | null {
  return pinned[0] ?? [...bots].sort(comparePodBots)[0] ?? null
}

/**
 * Pins or unpins a bot. A pin past POD_PINNED_MAX is refused: the pins stay as they were. Pins of
 * bots the host no longer lists (`known` leaves them out) are dropped only when the stage is full
 * and the new pin needs their place, so a bot the host left out for a moment keeps its pin.
 */
export function setPodPin(
  pinnedIds: readonly string[],
  botId: string,
  pinned: boolean,
  known?: ReadonlySet<string>
): string[] {
  const without = pinnedIds.filter((id) => id !== botId)
  if (!pinned) {
    return without
  }
  if (pinnedIds.includes(botId) || (known && !known.has(botId))) {
    return [...pinnedIds]
  }
  if (without.length < POD_PINNED_MAX) {
    return [...without, botId]
  }
  const available = known ? without.filter((id) => known.has(id)) : without
  return available.length >= POD_PINNED_MAX ? [...pinnedIds] : [...available, botId]
}

export function togglePodPin(pinnedIds: readonly string[], botId: string): string[] {
  return setPodPin(pinnedIds, botId, !pinnedIds.includes(botId))
}

/**
 * Moves a pin one place earlier (-1) or later (1) on the stage. `shown` are the pins on screen:
 * the bot swaps with its nearest shown neighbour, so a move is never spent on a pin of a bot the
 * host no longer lists.
 */
export function movePodPin(
  pinnedIds: readonly string[],
  botId: string,
  delta: -1 | 1,
  shown?: ReadonlySet<string>
): string[] {
  const from = pinnedIds.indexOf(botId)
  if (from === -1) {
    return [...pinnedIds]
  }
  let to = from + delta
  while (to >= 0 && to < pinnedIds.length && shown && !shown.has(pinnedIds[to] ?? '')) {
    to += delta
  }
  const other = pinnedIds[to]
  if (other === undefined) {
    return [...pinnedIds]
  }
  const next = [...pinnedIds]
  next[from] = other
  next[to] = botId
  return next
}

/**
 * Puts a bot's pin at `index` among the pins on screen (`shown`; every pin when left out): a pinned
 * bot moves among the visible slots. A new pin goes before the visible pin at `index`, or after
 * the last visible pin at the end. A new pin past POD_PINNED_MAX is refused.
 */
export function podPlacePin(
  pinnedIds: readonly string[],
  botId: string,
  index: number,
  shown?: ReadonlySet<string>,
  known?: ReadonlySet<string>
): string[] {
  const isShown = (id: string) => id === botId || !shown || shown.has(id)
  if (pinnedIds.includes(botId)) {
    const visible = pinnedIds.filter(isShown)
    const reordered = podMoved(visible, visible.indexOf(botId), index)
    let slot = 0
    return pinnedIds.map((id) => (isShown(id) ? reordered[slot++]! : id))
  }
  const pinned = setPodPin(pinnedIds, botId, true, known)
  if (!pinned.includes(botId)) {
    return [...pinnedIds]
  }
  const base = pinned.filter((id) => id !== botId)
  const visible = base.filter((id) => !shown || shown.has(id))
  const before = visible[Math.max(0, index)]
  const last = visible[visible.length - 1]
  const at =
    before !== undefined
      ? base.indexOf(before)
      : last !== undefined
        ? base.indexOf(last) + 1
        : base.length
  return [...base.slice(0, at), botId, ...base.slice(at)]
}

export function normalizePodQuery(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase()
}

export function podBotMatches(bot: PodBot, query: string): boolean {
  const needle = normalizePodQuery(query)
  if (needle.length === 0) {
    return true
  }
  return [bot.name, bot.preview ?? ''].some((text) => normalizePodQuery(text).includes(needle))
}

/**
 * The compact list under the pinned stage. Plain "すべて" leaves the pinned bots out (they are on
 * the stage, and never in both places); search, "要確認" and "実行中" look across every bot.
 * "要確認" puts the most waiting first. `flat` lists every bot with no stage above (the search
 * screen).
 */
export function podListedBots(
  bots: readonly PodBot[],
  options: { filter: PodListFilter; query: string; pinned: readonly PodBot[]; flat?: boolean }
): PodBot[] {
  const searching = normalizePodQuery(options.query).length > 0
  const pinnedIds = new Set(options.pinned.map((bot) => bot.id))
  const matching = bots.filter((bot) => podBotMatches(bot, options.query))
  if (options.filter === 'needs-you') {
    return matching
      .filter((bot) => bot.needsYou > 0)
      .sort((a, b) => b.needsYou - a.needsYou || comparePodBots(a, b))
  }
  if (options.filter === 'working') {
    return matching.filter(podBotBusy).sort(comparePodBots)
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
