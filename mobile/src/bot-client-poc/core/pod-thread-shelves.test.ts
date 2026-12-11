import { describe, expect, it } from 'vitest'
import type { PodThread } from './pod-chat-model'
import {
  POD_NO_THREAD_MARKS,
  podBotChatIds,
  podBotOpenCount,
  podBulkHideCandidates,
  podThreadHostOpen,
  podThreadOffersDelete,
  podThreadPastBadge,
  podThreadShelves
} from './pod-thread-shelves'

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

const home = thread('home', { home: true, origin: 'home', tab: false })

function runs(count: number): PodThread[] {
  return Array.from({ length: count }, (_, index) =>
    thread(`run-${index + 1}`, { title: `Digest run ${index + 1}`, origin: 'automation' })
  )
}

const ids = (list: readonly PodThread[]) => list.map((each) => each.chatId)

describe('podThreadShelves', () => {
  it('counts only Home when a hundred finished runs lost their tabs', () => {
    const threads = [home, ...runs(100)]
    const shelves = podThreadShelves(threads, null, POD_NO_THREAD_MARKS)
    expect(ids(shelves.open)).toEqual(['home'])
    expect(shelves.past).toHaveLength(100)
    const chatIds = podBotChatIds(threads)
    expect(podBotOpenCount(chatIds, POD_NO_THREAD_MARKS)).toBe(1)
  })

  it('keeps the current Home without a tab, and sends an ended Home to the history', () => {
    const ended = thread('old-home', { origin: 'home', closed: true, closedAt: 5 })
    const shelves = podThreadShelves([home, ended], null, POD_NO_THREAD_MARKS)
    expect(ids(shelves.open)).toEqual(['home'])
    expect(ids(shelves.past)).toEqual(['old-home'])
    expect(podThreadPastBadge(ended, 'past')).toBe('終了')
  })

  it('opens a desktop tab, a reply running, one waiting on the person and one kept on the phone', () => {
    const threads = [
      home,
      thread('tab', { tab: true }),
      thread('replying', { live: 'replying' }),
      thread('asks', { live: 'needs-you' }),
      thread('item', { itemsChatId: 'item-root' }),
      thread('kept'),
      thread('quiet'),
      thread('ended-tab', { tab: true, closed: true })
    ]
    const counts = new Map([['item-root', 1]])
    const marks = { hidden: new Set<string>(), kept: new Set(['kept', 'ended-tab']) }
    const shelves = podThreadShelves(threads, counts, marks)
    expect(ids(shelves.open)).toEqual([
      'home',
      'tab',
      'replying',
      'asks',
      'item',
      'kept',
      'ended-tab'
    ])
    expect(ids(shelves.past)).toEqual(['quiet'])
  })

  it('keeps every open conversation of a host that never says about tabs', () => {
    const legacy = (chatId: string, extra: Partial<PodThread> = {}) =>
      thread(chatId, { tab: undefined, ...extra })
    const threads = [
      legacy('home', { home: true, origin: 'home' }),
      legacy('side'),
      legacy('mail', { origin: 'slack' }),
      legacy('nightly', { origin: 'automation' }),
      legacy('ended', { closed: true }),
      legacy('terminal', { origin: 'automation', run: { automationId: 'a', runId: 'r' } })
    ]
    const shelves = podThreadShelves(threads, null, POD_NO_THREAD_MARKS)
    expect(ids(shelves.open)).toEqual(['home', 'side', 'mail'])
    expect(ids(shelves.past)).toEqual(['nightly', 'ended', 'terminal'])
    expect(podThreadHostOpen(threads[1]!)).toBe(true)
  })

  it('never opens a terminal-only run, even running or kept, and never offers to delete it', () => {
    const terminal = thread('run:1', {
      origin: 'automation',
      live: 'replying',
      run: { automationId: 'a', runId: '1' }
    })
    const marks = { hidden: new Set<string>(), kept: new Set(['run:1']) }
    expect(podThreadShelves([terminal], null, marks).past).toEqual([terminal])
    expect(podThreadOffersDelete(terminal)).toBe(false)
    expect(podThreadPastBadge(terminal, 'past')).toBe('ターミナル実行')
    expect(podBotChatIds([terminal])).toEqual({ open: [], past: [] })
  })

  it('takes hidden chats off both shelves, by either id, but never Home', () => {
    const cleared = thread('live-session', { itemsChatId: 'root', tab: true })
    const marks = { hidden: new Set(['root', 'home', 'run-1']), kept: new Set<string>() }
    const shelves = podThreadShelves([home, cleared, ...runs(2)], null, marks)
    expect(ids(shelves.open)).toEqual(['home'])
    expect(ids(shelves.hidden)).toEqual(['live-session', 'run-1'])
    expect(ids(shelves.past)).toEqual(['run-2'])
  })
})

describe('podBotOpenCount', () => {
  it('counts open ids not hidden, and past ids the phone keeps open', () => {
    const chatIds = { open: ['home', 'tab-a', 'tab-b'], past: ['run-1', 'run-2'] }
    expect(podBotOpenCount(chatIds, POD_NO_THREAD_MARKS)).toBe(3)
    expect(
      podBotOpenCount(chatIds, { hidden: new Set(['tab-b', 'run-2']), kept: new Set(['run-2']) })
    ).toBe(2)
    expect(
      podBotOpenCount(chatIds, { hidden: new Set<string>(), kept: new Set(['run-1', 'gone']) })
    ).toBe(4)
  })
})

describe('podBulkHideCandidates', () => {
  it('sweeps quiet history but never Home, the chat shown, one replying or one waiting', () => {
    const past = [
      home,
      thread('shown'),
      thread('live-id', { itemsChatId: 'shown-root' }),
      thread('replying', { live: 'replying', closed: true }),
      thread('asks', { live: 'needs-you' }),
      thread('item', { itemsChatId: 'item-root' }),
      thread('ended', { closed: true }),
      ...runs(3)
    ]
    const counts = new Map([['item-root', 2]])
    expect(ids(podBulkHideCandidates(past, counts, 'shown'))).toEqual([
      'live-id',
      'ended',
      'run-1',
      'run-2',
      'run-3'
    ])
    expect(ids(podBulkHideCandidates(past, counts, 'shown-root'))).not.toContain('live-id')
  })
})

describe('podThreadOffersDelete', () => {
  it("guards Home, another person's live Home and a group room's chat", () => {
    expect(podThreadOffersDelete(home)).toBe(false)
    expect(podThreadOffersDelete(thread('theirs', { homeOf: 'Aki' }))).toBe(false)
    expect(podThreadOffersDelete(thread('theirs-ended', { homeOf: 'Aki', closed: true }))).toBe(
      true
    )
    expect(podThreadOffersDelete(thread('bot-group-member-1', { groupRoom: true }))).toBe(false)
    expect(podThreadOffersDelete(thread('old-home', { origin: 'home', closed: true }))).toBe(true)
    expect(podThreadOffersDelete(thread('side'))).toBe(true)
  })
})
