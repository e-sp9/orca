import { describe, expect, it } from 'vitest'
import { podBotWithThreads, podBotWithoutChats } from './pod-bot-activity'
import { podListedBots, podWorkingTotal } from './pod-bot-list'
import { podBotStatus, podBotStatusLabel } from './pod-bot-profile'
import type { PodBot, PodThread, PodThreadWorker } from './pod-chat-model'
import { POD_NO_THREAD_MARKS, podBulkHideCandidates, podThreadShelves } from './pod-thread-shelves'
import { podQuickThreads } from './pod-thread-switch'
import {
  POD_NO_WORKERS,
  podBotBusy,
  podBotWorkerLine,
  podBotWorkerSpoken,
  podBotWorkers,
  podBotWorkersOf,
  podProfileWorkers,
  podThreadWorkerMark,
  podThreadWorkerNotice,
  podThreadWorkers,
  podWorkerActive,
  podWorkerElapsed,
  podWorkerHeadline,
  podWorkerSpoken,
  podWorkerStateLabel
} from './pod-workers'

const MINUTE = 60_000
const NOW = Date.UTC(2026, 11, 12, 9, 0)

function worker(key: string, extra: Partial<PodThreadWorker> = {}): PodThreadWorker {
  return { key, title: `task ${key}`, state: 'running', startedAt: NOW - 6 * MINUTE, ...extra }
}

function thread(chatId: string, extra: Partial<PodThread> = {}): PodThread {
  return {
    chatId,
    itemsChatId: chatId,
    title: chatId,
    home: false,
    live: 'idle',
    lastActiveAt: 0,
    preview: null,
    closed: false,
    origin: 'side',
    tab: false,
    ...extra
  }
}

function withWorkers(chatId: string, rows: PodThreadWorker[], total = rows.length) {
  return thread(chatId, { running: rows, runningTotal: total })
}

function bot(id: string, extra: Partial<PodBot> = {}): PodBot {
  return {
    id,
    name: id,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt: 0,
    avatarColor: null,
    workspaceId: null,
    createdAt: null,
    ...extra
  }
}

/** Every word a worker line can say, for the brand check. */
function allWords(): string[] {
  const states: PodThreadWorker['state'][] = [
    'running',
    'needs-you',
    'asking-bot',
    'unreachable',
    'done',
    'failed'
  ]
  const rows = states.map((state) => worker(state, { state }))
  const workers = podThreadWorkers(withWorkers('c', rows, rows.length + 2))
  const bots = [
    bot('a', { runningWorkerCount: 2, unsettledWorkerCount: 3, runningWorkerTitle: 't' }),
    bot('b', { runningWorkerCount: 0, unsettledWorkerCount: 1 })
  ]
  return [
    ...rows.map(podWorkerStateLabel),
    podWorkerHeadline(workers)?.head ?? '',
    podWorkerSpoken(workers, NOW),
    podThreadWorkerMark(workers) ?? '',
    podThreadWorkerNotice(workers) ?? '',
    ...bots.flatMap((each) => [
      podBotWorkerLine(each)?.status ?? '',
      podBotWorkerSpoken(each) ?? '',
      podProfileWorkers(each)?.value ?? ''
    ])
  ]
}

it('excludes ambiguous handed-over terminals from the worker bar, counts and filter', () => {
  const ambiguous = worker('idle-terminal', { note: 'handed-over' })
  const quietChat = withWorkers('side', [ambiguous], 1)
  const quiet = podThreadWorkers(quietChat)
  expect(podWorkerActive(ambiguous)).toBe(false)
  expect(quiet.rows).toEqual([])
  expect(podWorkerHeadline(quiet)).toBeNull()
  expect(podThreadWorkerMark(quiet)).toBeNull()
  const listed = podBotWithThreads(bot('b1'), [quietChat], true)
  expect(listed.chatIds?.open).toEqual([])
  expect(podListedBots([listed], { filter: 'working', query: '', pinned: [] })).toEqual([])

  const asking = worker('asking', { note: 'handed-over', state: 'asking-bot' })
  const waiting = worker('waiting', { note: 'handed-over', state: 'needs-you' })
  const dispatch = worker('dispatch', { note: 'handed-over', dispatchId: 'd1' })
  const mixed = podThreadWorkers(withWorkers('side', [ambiguous, asking, waiting, dispatch], 5))
  expect(mixed.rows.map((row) => row.key)).toEqual(['asking', 'dispatch', 'waiting'])
  expect(mixed).toMatchObject({ active: 2, unsettled: 4, unlisted: 1 })
})

describe('a worker at work', () => {
  it('is running with its turn going, or asking its bot; a finished turn or a question waits', () => {
    expect(podWorkerActive(worker('a'))).toBe(true)
    expect(podWorkerActive(worker('a', { state: 'asking-bot' }))).toBe(true)
    expect(podWorkerActive(worker('a', { idle: true }))).toBe(false)
    expect(podWorkerActive(worker('a', { waitsOnBackground: true }))).toBe(false)
    expect(podWorkerActive(worker('a', { state: 'needs-you' }))).toBe(false)
    expect(podWorkerActive(worker('a', { state: 'unreachable' }))).toBe(false)
  })

  it('says each state in a word', () => {
    expect(podWorkerStateLabel(worker('a'))).toBe('実行中')
    expect(podWorkerStateLabel(worker('a', { idle: true }))).toBe('待機中')
    expect(podWorkerStateLabel(worker('a', { state: 'asking-bot' }))).toBe('Bot に質問中')
    expect(podWorkerStateLabel(worker('a', { state: 'needs-you' }))).toBe('確認待ち')
    expect(podWorkerStateLabel(worker('a', { state: 'unreachable' }))).toBe('状態不明')
  })
})

describe('podThreadWorkers', () => {
  it('has nothing for a chat without workers', () => {
    expect(podThreadWorkers(thread('c'))).toBe(POD_NO_WORKERS)
    expect(podThreadWorkers(null)).toBe(POD_NO_WORKERS)
  })

  it('lists those at work first, and leads with the newest at work', () => {
    const waiting = worker('w', { state: 'needs-you', startedAt: NOW - MINUTE })
    const old = worker('old', { startedAt: NOW - 30 * MINUTE })
    const fresh = worker('fresh', { startedAt: NOW - 2 * MINUTE })
    const read = podThreadWorkers(withWorkers('c', [waiting, old, fresh]))
    expect(read.rows.map((row) => row.key)).toEqual(['old', 'fresh', 'w'])
    expect(read).toMatchObject({ active: 2, unsettled: 3, unlisted: 0 })
    expect(read.lead?.key).toBe('fresh')
  })

  it('counts rows it could not read from the total, never as none', () => {
    const read = podThreadWorkers(withWorkers('c', [worker('a')], 3))
    expect(read).toMatchObject({ active: 1, unsettled: 3, unlisted: 2 })
    const unread = podThreadWorkers(withWorkers('c', [], 2))
    expect(unread).toMatchObject({ active: 0, unsettled: 2, unlisted: 2, lead: null })
    expect(podWorkerHeadline(unread)?.head).toBe('ワーカー 2 件が未完了')
  })
})

describe('the folded line', () => {
  it('names one worker with its task and how long it has run', () => {
    const one = podThreadWorkers(withWorkers('c', [worker('a', { title: 'E2E を実行' })]))
    expect(podWorkerHeadline(one)).toEqual({
      head: 'ワーカー実行中',
      task: 'E2E を実行',
      tone: 'active'
    })
    expect(podWorkerSpoken(one, NOW)).toBe('ワーカー実行中、E2E を実行、経過 6分')
  })

  it('counts several and leads with the newest task', () => {
    const two = podThreadWorkers(
      withWorkers('c', [
        worker('a', { title: '古い', startedAt: NOW - 20 * MINUTE }),
        worker('b', { title: '新しい', startedAt: NOW - MINUTE }),
        worker('c', { state: 'needs-you' })
      ])
    )
    expect(podWorkerHeadline(two)).toMatchObject({ head: 'ワーカー 2 件実行中', task: '新しい' })
    expect(podWorkerSpoken(two, NOW)).toContain('ほかに未完了 1 件')
  })

  it('says what waiting workers wait on, exactly when they agree', () => {
    const asking = podThreadWorkers(withWorkers('c', [worker('a', { state: 'needs-you' })]))
    expect(podWorkerHeadline(asking)).toMatchObject({ head: 'ワーカー確認待ち', tone: 'needs' })
    const idle = podThreadWorkers(
      withWorkers('c', [worker('a', { idle: true }), worker('b', { waitsOnBackground: true })])
    )
    expect(podWorkerHeadline(idle)).toMatchObject({ head: 'ワーカー 2 件が待機中', tone: 'quiet' })
    const mixed = podThreadWorkers(
      withWorkers('c', [worker('a', { idle: true }), worker('b', { state: 'unreachable' })])
    )
    expect(podWorkerHeadline(mixed)?.head).toBe('ワーカー 2 件が未完了')
  })

  it('tells the time to the minute', () => {
    expect(podWorkerElapsed(NOW - 20_000, NOW)).toBe('1分未満')
    expect(podWorkerElapsed(NOW - 6 * MINUTE, NOW)).toBe('6分')
    expect(podWorkerElapsed(NOW - 72 * MINUTE, NOW)).toBe('1時間12分')
    expect(podWorkerElapsed(NOW - 120 * MINUTE, NOW)).toBe('2時間')
    expect(podWorkerElapsed(NOW - 50 * 60 * MINUTE, NOW)).toBe('2日')
    expect(podWorkerElapsed(Number.NaN, NOW)).toBe('')
  })
})

describe('marks on tabs, rows and sheets', () => {
  it('marks a chat with its workers', () => {
    expect(podThreadWorkerMark(podThreadWorkers(withWorkers('c', [worker('a')])))).toBe(
      'ワーカー実行中'
    )
    expect(
      podThreadWorkerMark(podThreadWorkers(withWorkers('c', [worker('a'), worker('b')])))
    ).toBe('ワーカー 2 件実行中')
    expect(podThreadWorkerMark(POD_NO_WORKERS)).toBeNull()
  })

  it('warns before a chat with workers out is deleted', () => {
    expect(
      podThreadWorkerNotice(
        podThreadWorkers(
          withWorkers('c', [worker('a'), worker('b'), worker('c', { state: 'needs-you' })])
        )
      )
    ).toBe('実行中のワーカーが 2 件あります（ほかに未完了 1 件）')
    expect(
      podThreadWorkerNotice(podThreadWorkers(withWorkers('c', [worker('a', { idle: true })])))
    ).toBe('完了していないワーカーが 1 件あります')
    expect(podThreadWorkerNotice(POD_NO_WORKERS)).toBeNull()
  })

  it('never names the desktop app in what it says', () => {
    expect(allWords().join(' ')).not.toMatch(/orca/i)
  })
})

describe('a bot with workers', () => {
  const threads = [
    thread('home', { home: true, origin: 'home', tab: true }),
    withWorkers('side', [
      worker('a', { title: '新しい', startedAt: NOW - MINUTE }),
      worker('b', { startedAt: NOW - 9 * MINUTE }),
      worker('c', { state: 'needs-you' })
    ]),
    withWorkers('other', [worker('d', { title: '古い', startedAt: NOW - 40 * MINUTE })], 2)
  ]

  it('sums its chats, the newest task leading', () => {
    expect(podBotWorkersOf(threads)).toMatchObject({
      runningWorkerCount: 3,
      unsettledWorkerCount: 5,
      runningWorkerTitle: '新しい'
    })
  })

  it('leaves a chat deleted here out of every count', () => {
    const listed = podBotWithThreads(bot('b1'), threads, true)
    const after = podBotWithoutChats(listed, new Set(['side']))
    expect(after).toMatchObject({
      runningWorkerCount: 1,
      unsettledWorkerCount: 2,
      runningWorkerTitle: '古い'
    })
    expect(after.chatIds?.open).toEqual(['home', 'other'])
    expect(podBotWorkers(after.workerChats ?? [], new Set(['other']))).toMatchObject({
      runningWorkerCount: 0,
      unsettledWorkerCount: 0,
      runningWorkerTitle: null
    })
  })

  it('reads as busy on the list, with its worker line and status', () => {
    const one = bot('one', { runningWorkerCount: 1, runningWorkerTitle: '仕分け' })
    const two = bot('two', { runningWorkerCount: 2, runningWorkerTitle: 'E2E' })
    const waiting = bot('wait', { runningWorkerCount: 0, unsettledWorkerCount: 1 })
    expect(podBotBusy(one)).toBe(true)
    expect(podBotBusy(waiting)).toBe(false)
    expect(podBotWorkerLine(one)).toEqual({ status: 'ワーカー実行中', task: '仕分け' })
    expect(podBotWorkerLine(two)).toEqual({ status: 'ワーカー 2 件実行中', task: 'E2E' })
    expect(podBotWorkerLine(waiting)).toEqual({ status: '未完了のワーカー 1 件', task: null })
    expect(podBotWorkerLine(bot('none'))).toBeNull()
    expect(podBotStatusLabel(podBotStatus(two))).toBe('ワーカー 2 件実行中')
    expect(podBotStatus({ ...two, working: true }).kind).toBe('working')
    expect(podProfileWorkers(two)).toEqual({ label: '実行中のワーカー', value: 'E2E ほか 1 件' })
  })

  it('counts each busy bot once for 実行中, and lists a bot whose workers are at work', () => {
    const bots = [
      bot('replying', { working: true, lastActiveAt: 3 }),
      bot('both', { working: true, runningWorkerCount: 2, lastActiveAt: 2 }),
      bot('workers', { runningWorkerCount: 1, lastActiveAt: 1 }),
      bot('waiting', { unsettledWorkerCount: 1 }),
      bot('quiet')
    ]
    expect(podWorkingTotal(bots)).toBe(3)
    expect(
      podListedBots(bots, { filter: 'working', query: '', pinned: [] }).map((each) => each.id)
    ).toEqual(['replying', 'both', 'workers'])
  })
})

describe('chats with workers on the shelves', () => {
  const quietHome = thread('home', { home: true, origin: 'home' })
  const out = withWorkers('out', [worker('a')])
  const waitingOut = withWorkers('waiting', [worker('b', { state: 'needs-you' })])
  const finished = thread('done')
  const ended = withWorkers('ended', [worker('c')])
  const closed = { ...ended, closed: true }

  it('keeps a chat whose tab closed open while a worker is out, and out of a sweep', () => {
    const shelves = podThreadShelves(
      [quietHome, out, waitingOut, finished, closed],
      new Map(),
      POD_NO_THREAD_MARKS
    )
    expect(shelves.open.map((each) => each.chatId)).toEqual(['home', 'out', 'waiting'])
    expect(shelves.past.map((each) => each.chatId)).toEqual(['done', 'ended'])
    expect(
      podBulkHideCandidates([out, waitingOut, finished, closed], new Map(), null).map(
        (each) => each.chatId
      )
    ).toEqual(['done'])
  })

  it('still lets a chat the person hid here stay hidden', () => {
    const shelves = podThreadShelves([quietHome, out], new Map(), {
      hidden: new Set(['out']),
      kept: new Set()
    })
    expect(shelves.hidden.map((each) => each.chatId)).toEqual(['out'])
  })

  it('puts a chat with workers at work beside the replying ones on the quick bar', () => {
    const older = thread('older', { tab: true, lastActiveAt: 50 })
    const busy = withWorkers('busy', [worker('a')])
    expect(
      podQuickThreads([quietHome, older, busy], null, new Map()).map((each) => each.chatId)
    ).toEqual(['home', 'busy', 'older'])
  })
})
