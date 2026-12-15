// The workers a bot's chats started (Dispatches, a handed-over agent, a run's terminal), as the chat
// tree the list already reads says: which are at work now and which wait, the bot's totals, and what
// the list, the tabs, the sheets and the chat's worker bar say about them. Kept pure so the counts
// and the wording are tested without a renderer.
import { chatJa } from '../locales/pod-chat-ja'
import type {
  PodBot,
  PodThread,
  PodThreadWorker,
  PodWorkerChat,
  PodWorkerState
} from './pod-chat-model'

// Older hosts also report idle, non-Dispatch terminals as running handed-over workers.
function ambiguousHandoff(worker: PodThreadWorker): boolean {
  return worker.note === 'handed-over' && worker.state === 'running' && !worker.dispatchId
}

/** At work now: running with its turn still going, or asking its bot. A finished turn waiting on
 *  background tasks it started, or an open Dispatch whose agent stopped, waits instead. */
export function podWorkerActive(worker: PodThreadWorker): boolean {
  return (
    worker.state === 'asking-bot' ||
    (worker.state === 'running' &&
      !worker.idle &&
      !worker.waitsOnBackground &&
      !ambiguousHandoff(worker))
  )
}

function settled(state: PodWorkerState): boolean {
  return state === 'done' || state === 'failed'
}

export type PodThreadWorkers = {
  /** The rows the host listed, at work first, then waiting (each in the host's order). */
  rows: readonly PodThreadWorker[]
  active: number
  /** Every unsettled worker the host counts, the rows it left out included. */
  unsettled: number
  /** Counted but not listed: paged out, or a row this build could not read. */
  unlisted: number
  /** The newest at work, else the first waiting. */
  lead: PodThreadWorker | null
}

export const POD_NO_WORKERS: PodThreadWorkers = {
  rows: [],
  active: 0,
  unsettled: 0,
  unlisted: 0,
  lead: null
}

function newest(workers: readonly PodThreadWorker[]): PodThreadWorker | null {
  let lead: PodThreadWorker | null = null
  for (const worker of workers) {
    if (!lead || worker.startedAt > lead.startedAt) {
      lead = worker
    }
  }
  return lead
}

/** A chat's workers. A total over the rows read counts the missing ones as unsettled, never as none. */
export function podThreadWorkers(
  thread: Pick<PodThread, 'running' | 'runningTotal'> | null | undefined
): PodThreadWorkers {
  const rows = thread?.running ?? []
  const ignored = rows.filter(ambiguousHandoff).length
  const listed = rows.filter((worker) => !ambiguousHandoff(worker) && !settled(worker.state))
  const total = (thread?.runningTotal ?? 0) - ignored
  if (listed.length === 0 && total <= 0) {
    return POD_NO_WORKERS
  }
  const atWork = listed.filter(podWorkerActive)
  const waiting = listed.filter((worker) => !podWorkerActive(worker))
  const unsettled = Math.max(listed.length, total)
  return {
    rows: [...atWork, ...waiting],
    active: atWork.length,
    unsettled,
    unlisted: unsettled - listed.length,
    lead: newest(atWork) ?? waiting[0] ?? null
  }
}

/** Whether the chat has a worker the host hasn't settled. */
export function podThreadHasWorkers(thread: Pick<PodThread, 'running' | 'runningTotal'>): boolean {
  return podThreadWorkers(thread).unsettled > 0
}

/** The chats with unsettled workers, for the bot list. */
export function podWorkerChats(threads: readonly PodThread[]): PodWorkerChat[] {
  const chats: PodWorkerChat[] = []
  for (const thread of threads) {
    const workers = podThreadWorkers(thread)
    if (workers.unsettled === 0) {
      continue
    }
    const lead = workers.active > 0 ? workers.lead : null
    chats.push({
      itemsChatId: thread.itemsChatId,
      active: workers.active,
      unsettled: workers.unsettled,
      lead: lead ? { title: lead.title, startedAt: lead.startedAt } : null
    })
  }
  return chats
}

export type PodBotWorkers = Required<
  Pick<PodBot, 'workerChats' | 'runningWorkerCount' | 'unsettledWorkerCount' | 'runningWorkerTitle'>
>

/** A bot's totals over its chats' workers; `gone` are chats deleted here, which no longer count. */
export function podBotWorkers(
  chats: readonly PodWorkerChat[],
  gone?: ReadonlySet<string>
): PodBotWorkers {
  const kept = gone ? chats.filter((chat) => !gone.has(chat.itemsChatId)) : [...chats]
  let running = 0
  let unsettled = 0
  let lead: PodWorkerChat['lead'] = null
  for (const chat of kept) {
    running += chat.active
    unsettled += chat.unsettled
    if (chat.lead && (!lead || chat.lead.startedAt > lead.startedAt)) {
      lead = chat.lead
    }
  }
  return {
    workerChats: kept,
    runningWorkerCount: running,
    unsettledWorkerCount: unsettled,
    runningWorkerTitle: lead?.title ?? null
  }
}

/** A bot's workers from its chats as read. */
export function podBotWorkersOf(threads: readonly PodThread[]): PodBotWorkers {
  return podBotWorkers(podWorkerChats(threads))
}

/** A bot shows as at work: a chat replying, or a worker at work. */
export function podBotBusy(bot: Pick<PodBot, 'working' | 'runningWorkerCount'>): boolean {
  return bot.working === true || (bot.runningWorkerCount ?? 0) > 0
}

/** A worker's state in a word, as a row of the worker bar shows it. */
export function podWorkerStateLabel(worker: PodThreadWorker): string {
  switch (worker.state) {
    case 'running':
      return worker.idle || worker.waitsOnBackground ? '待機中' : '実行中'
    case 'asking-bot':
      return 'Bot に質問中'
    case 'needs-you':
      return '確認待ち'
    case 'unreachable':
      return '状態不明'
    case 'done':
      return '完了'
    case 'failed':
      return '失敗'
  }
}

/** The tone a worker's state is drawn in: at work, waiting on the person, or quiet. */
export function podWorkerTone(worker: PodThreadWorker): 'active' | 'needs' | 'quiet' {
  if (podWorkerActive(worker)) {
    return 'active'
  }
  return worker.state === 'needs-you' ? 'needs' : 'quiet'
}

/** How long a worker has run, to the minute: "1分未満", "6分", "1時間12分", "2日". */
export function podWorkerElapsed(startedAt: number, now: number): string {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now) || startedAt <= 0) {
    return ''
  }
  const minutes = Math.floor(Math.max(0, now - startedAt) / 60_000)
  if (minutes < 1) {
    return '1分未満'
  }
  if (minutes < 60) {
    return `${minutes}分`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    const rest = minutes % 60
    return rest > 0 ? `${hours}時間${rest}分` : `${hours}時間`
  }
  return `${Math.floor(hours / 24)}日`
}

/** What the waiting workers are doing, in one word when they agree. */
function waitingWord(rows: readonly PodThreadWorker[]): string {
  const words = new Set(rows.filter((worker) => !podWorkerActive(worker)).map(podWorkerStateLabel))
  const [only] = words
  return words.size === 1 && only ? only : '未完了'
}

export type PodWorkerHeadline = {
  /** "ワーカー実行中", "ワーカー 2件が実行中", "ワーカー確認待ち". */
  head: string
  /** The lead worker's task; null when no row was read. */
  task: string | null
  tone: 'active' | 'needs' | 'quiet'
}

/** The worker bar's folded line; null when the chat has no unsettled worker. */
export function podWorkerHeadline(workers: PodThreadWorkers): PodWorkerHeadline | null {
  if (workers.unsettled === 0) {
    return null
  }
  const task = workers.lead?.title ?? null
  if (workers.active > 0) {
    return {
      head: workers.active === 1 ? 'ワーカー実行中' : `ワーカー ${workers.active}件が実行中`,
      task,
      tone: 'active'
    }
  }
  const word = workers.rows.length > 0 ? waitingWord(workers.rows) : '未完了'
  const needs = workers.rows.length > 0 && workers.rows.every((row) => row.state === 'needs-you')
  return {
    head: workers.unsettled === 1 ? `ワーカー${word}` : `ワーカー ${workers.unsettled}件が${word}`,
    task,
    tone: needs ? 'needs' : 'quiet'
  }
}

/** What a screen reader hears for the worker bar, folded. */
export function podWorkerSpoken(workers: PodThreadWorkers, now: number): string {
  const line = podWorkerHeadline(workers)
  if (!line) {
    return ''
  }
  const parts = [line.head]
  if (line.task) {
    parts.push(line.task)
  }
  if (workers.active === 1 && workers.lead) {
    const elapsed = podWorkerElapsed(workers.lead.startedAt, now)
    if (elapsed) {
      parts.push(`経過 ${elapsed}`)
    }
  }
  const waiting = workers.unsettled - workers.active
  if (workers.active > 0 && waiting > 0) {
    parts.push(`ほかに未完了 ${waiting} 件`)
  }
  return parts.join('、')
}

/** A chat's worker mark, as a tab and a history row say it; null without workers. */
export function podThreadWorkerMark(workers: PodThreadWorkers): string | null {
  if (workers.active > 0) {
    return workers.active === 1 ? 'ワーカー実行中' : `ワーカー実行中（${workers.active}件）`
  }
  const line = podWorkerHeadline(workers)
  return line ? line.head : null
}

export function podBotWorkerLine(
  bot: Pick<PodBot, 'runningWorkerCount' | 'unsettledWorkerCount' | 'runningWorkerTitle'>
): { status: string; task: string | null } | null {
  const running = bot.runningWorkerCount ?? 0
  if (running > 0) {
    const status = running === 1 ? 'ワーカー実行中' : `ワーカー ${running}件実行中`
    return { status, task: bot.runningWorkerTitle ?? null }
  }
  const waiting = bot.unsettledWorkerCount ?? 0
  return waiting > 0 ? { status: `未完了のワーカー ${waiting}件`, task: null } : null
}

/** The bot's workers in words for a screen reader and the sheets: "ワーカー 2 件実行中". */
export function podBotWorkerSpoken(
  bot: Pick<PodBot, 'runningWorkerCount' | 'unsettledWorkerCount'>
): string | null {
  const running = bot.runningWorkerCount ?? 0
  if (running > 0) {
    return `ワーカー ${running} 件実行中`
  }
  const waiting = bot.unsettledWorkerCount ?? 0
  return waiting > 0 ? `未完了のワーカー ${waiting} 件` : null
}

/** The profile's worker row: the newest task at work and how many more, or how many wait; null
 *  without workers. */
export function podProfileWorkers(
  bot: Pick<PodBot, 'runningWorkerCount' | 'unsettledWorkerCount' | 'runningWorkerTitle'>
): { label: string; value: string } | null {
  const running = bot.runningWorkerCount ?? 0
  if (running > 0) {
    const title = bot.runningWorkerTitle ?? null
    const more = running - 1
    return {
      label: chatJa.runningWorkers,
      value: title ? (more > 0 ? `${title} ほか ${more} 件` : title) : `${running} 件`
    }
  }
  const waiting = bot.unsettledWorkerCount ?? 0
  return waiting > 0 ? { label: chatJa.worker, value: `未完了 ${waiting} 件` } : null
}

/** The tidy-up sheet's warning over a chat with workers out, so it isn't deleted under them; null
 *  without. */
export function podThreadWorkerNotice(workers: PodThreadWorkers): string | null {
  if (workers.active > 0) {
    const waiting = workers.unsettled - workers.active
    return `実行中のワーカーが ${workers.active} 件あります${waiting > 0 ? `（ほかに未完了 ${waiting} 件）` : ''}`
  }
  return workers.unsettled > 0 ? `完了していないワーカーが ${workers.unsettled} 件あります` : null
}
