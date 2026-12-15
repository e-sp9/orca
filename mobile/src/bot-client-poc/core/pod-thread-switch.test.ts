import { describe, expect, it } from 'vitest'
import type { PodThread } from './pod-chat-model'
import {
  podFilteredThreads,
  podQuickThreads,
  podQuickTitle,
  podSwitchableThreads,
  podThreadIsRun
} from './pod-thread-switch'

function thread(title: string, time = 0, extra: Partial<PodThread> = {}): PodThread {
  return {
    chatId: title,
    itemsChatId: title,
    title,
    home: false,
    closed: false,
    lastActiveAt: time,
    live: 'idle',
    preview: null,
    ...extra
  }
}

describe('chat switching', () => {
  const threads = [
    thread('Nightly run 5', 100),
    thread('Nightly run 4', 90, { live: 'replying' }),
    thread('Nightly run 3', 80),
    thread('notes', 2, { itemsChatId: 'original', preview: '更新手順' }),
    thread('run 2 draft', 4),
    thread('archive', 3, { closed: true }),
    thread('home', 1, { home: true })
  ]
  const counts = new Map([['original', 2]])
  it('lists the open chats with the shown one, Home first, then the shown, waiting and running', () => {
    const open = threads.filter((row) => !row.closed && row.chatId !== 'Nightly run 3')
    const current = threads.find((row) => row.chatId === 'Nightly run 3') ?? null
    expect(podQuickThreads(open, current, counts).map((row) => row.chatId)).toEqual([
      'home',
      'Nightly run 3',
      'notes',
      'Nightly run 4',
      'Nightly run 5',
      'run 2 draft'
    ])
    // The shown chat listed already is not doubled.
    expect(podQuickThreads(open, open[0] ?? null, null).map((row) => row.chatId)).toEqual([
      'home',
      'Nightly run 5',
      'Nightly run 4',
      'run 2 draft',
      'notes'
    ])
  })
  it('recognizes a run by origin or suffix and searches across open and past chats', () => {
    const shelves = {
      open: threads.filter((row) => row.home || row.title === 'notes'),
      past: threads.filter((row) => !row.home && row.title !== 'notes'),
      hidden: [thread('hidden draft', 1)]
    }
    expect(
      podFilteredThreads(shelves, counts, 'run', 'ＲＵＮ ４').map((row) => row.thread.chatId)
    ).toEqual(['Nightly run 4'])
    // Open lists its own shelf until something is typed; a search then reaches the history too.
    expect(podFilteredThreads(shelves, counts, 'open', '').map((row) => row.thread.chatId)).toEqual(
      ['notes', 'home']
    )
    expect(
      podFilteredThreads(shelves, counts, 'open', 'draft').map((row) => [
        row.thread.chatId,
        row.shelf
      ])
    ).toEqual([['run 2 draft', 'past']])
    expect(podFilteredThreads(shelves, counts, 'hidden', '').map((row) => row.shelf)).toEqual([
      'hidden'
    ])
    expect(podQuickTitle(thread('Nightly run 4'))).toBe('#4 Nightly')
    expect(
      podFilteredThreads(shelves, counts, 'needs', '手順').map((row) => row.thread.chatId)
    ).toEqual(['notes'])
    expect(podThreadIsRun(thread('Digest', 0, { origin: 'automation' }))).toBe(true)
    expect(podThreadIsRun(thread('Digest', 0, { run: { automationId: 'a', runId: 'r' } }))).toBe(
      true
    )
    expect(podThreadIsRun(thread('Digest'))).toBe(false)
  })
  it('keeps a newly acknowledged chat until the host lists it and uses the live Home session after a clear', () => {
    const listed = [thread('live', 0, { home: true, itemsChatId: 'original' })]
    expect(
      podSwitchableThreads(listed, 'original', null, ['new']).map((row) => row.chatId)
    ).toEqual(['live', 'new'])
    expect(podSwitchableThreads([], 'home', null, [])).toHaveLength(1)
  })
  it('preserves the picked chat until the host lists the same chat ID', () => {
    const picked = thread('Picked title', 1, { chatId: 'notes', itemsChatId: 'original' })
    const listed = thread('Updated title', 2, { chatId: 'notes', itemsChatId: 'current' })
    expect(podSwitchableThreads([], null, picked, [])).toEqual([picked])
    expect(podSwitchableThreads([listed], null, picked, [])).toEqual([listed])
  })
})

it('includes hidden chats under Needs you with their shelf intact', () => {
  const hidden = thread('question', 1, { live: 'needs-you' })
  expect(podFilteredThreads({ open: [], past: [], hidden: [hidden] }, null, 'needs', '')).toEqual([
    { thread: hidden, shelf: 'hidden' }
  ])
})
