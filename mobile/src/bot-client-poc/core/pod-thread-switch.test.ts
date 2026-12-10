import { describe, expect, it } from 'vitest'
import type { PodThread } from './pod-chat-model'
import {
  podFilteredThreads,
  podQuickThreads,
  podQuickTitle,
  podSwitchableThreads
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
  it('keeps Home and the current run reachable, then prioritizes stable item IDs and running chats', () => {
    expect(podQuickThreads(threads, 'Nightly run 3', counts).map((row) => row.chatId)).toEqual([
      'home',
      'Nightly run 3',
      'notes',
      'Nightly run 4',
      'run 2 draft'
    ])
  })
  it('recognizes the run suffix and searches within the chosen category', () => {
    expect(
      podFilteredThreads(threads, counts, 'run', 'ＲＵＮ ４').map((row) => row.chatId)
    ).toEqual(['Nightly run 4'])
    expect(
      podFilteredThreads(threads, counts, 'conversation', 'run').map((row) => row.chatId)
    ).toEqual(['run 2 draft'])
    expect(podQuickTitle(thread('Nightly run 4'))).toBe('#4 Nightly')
    expect(podFilteredThreads(threads, counts, 'needs', '手順').map((row) => row.chatId)).toEqual([
      'notes'
    ])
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
