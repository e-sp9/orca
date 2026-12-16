import { expect, it } from 'vitest'
import type { PodNeedsYouRow, PodThread } from './pod-chat-model'
import { podNeedsElsewhere, podNeedsYouCounts } from './pod-needs-elsewhere'
import { podQuickThreads } from './pod-thread-switch'

function thread(id: string, extra: Partial<PodThread> = {}): PodThread {
  return {
    chatId: id,
    itemsChatId: id,
    title: id,
    home: false,
    closed: false,
    lastActiveAt: 0,
    live: 'idle',
    preview: null,
    ...extra
  }
}
function row(id: string, n = 1, gone = false): PodNeedsYouRow {
  return {
    itemNumber: n,
    itemUid: `${id}-${n}`,
    itemTitle: id,
    chat: { id, title: id, gone },
    gist: null,
    hasLines: false,
    lastActivityAt: n
  }
}
const input = {
  tabs: [],
  shelves: { hidden: [], open: [], past: [] },
  gone: new Set(['local']),
  currentItemsChatId: 'current',
  threadsRead: false
}

it('keeps known deletions before the tree is read and defers only unknown chats', () => {
  const rows = [row('remote', 1, true), row('local', 2), row('missing', 3)]
  expect(podNeedsElsewhere({ ...input, rows }).entries).toMatchObject([
    { where: 'deleted', row: { itemNumber: 2 }, landsInHome: true, thread: null },
    { where: 'deleted', row: { itemNumber: 1 }, landsInHome: true, thread: null }
  ])
  expect(podNeedsElsewhere({ ...input, rows, threadsRead: true }).entries[0]).toMatchObject({
    where: 'unlisted',
    landsInHome: null,
    thread: null
  })
})
it('distinguishes hidden prompts, ended conversations and terminal runs without counting prompts twice', () => {
  const hidden = thread('hidden', { live: 'needs-you' })
  const ended = thread('ended', { closed: true })
  const terminal = thread('run', { run: { automationId: 'a', runId: 'b' } })
  const shelves = { open: [], past: [ended, terminal], hidden: [hidden] }
  expect(podNeedsElsewhere({ ...input, shelves, rows: [] }).entries).toEqual([
    { kind: 'chat-prompt', where: 'hidden', thread: hidden }
  ])
  const rows = [row('hidden'), row('ended', 2), row('run', 3)]
  expect(podNeedsElsewhere({ ...input, rows, shelves }).entries).toMatchObject([
    { where: 'terminal', thread: null, landsInHome: null },
    { where: 'ended', thread: ended, landsInHome: true },
    { where: 'hidden', kind: 'item', thread: hidden, landsInHome: false }
  ])
})
it('partitions all rows across the current chat, eight tabs and overflow in activity order', () => {
  const open = Array.from({ length: 10 }, (_, i) => thread(String(i), { lastActiveAt: i }))
  const rows = [...open.map((t) => row(t.chatId)), row('current'), row('current', 2), row('0', 5)]
  const counts = podNeedsYouCounts(rows)
  expect(counts.get('current')).toBe(2)
  expect(counts.get('0')).toBe(2)
  const tabs = podQuickThreads(open, null, counts)
  const result = podNeedsElsewhere({ ...input, rows, tabs, shelves: { ...input.shelves, open } })
  expect(result.entries.map((e) => e.thread?.chatId)).toEqual(['0', '0', '1'])
  expect(
    result.count + tabs.reduce((sum, t) => sum + (counts.get(t.itemsChatId) ?? 0), 0) + 2
  ).toBe(rows.length)
})

function waitingChats(count: number) {
  const home = thread('home', { home: true })
  const waiting = Array.from({ length: count }, (_, index) =>
    thread(`side-${index}`, { live: 'needs-you', lastActiveAt: index })
  )
  return { home, waiting, open: [home, ...waiting] }
}

it('has no off-tab prompts when all seven waiting side chats fit beside Home', () => {
  const { home, open } = waitingChats(7)
  const tabs = podQuickThreads(open, home, null)
  expect(
    podNeedsElsewhere({ ...input, rows: [], tabs, shelves: { ...input.shelves, open } })
  ).toEqual({ entries: [], count: 0 })
})

it('lists the eighth waiting side chat and follows the quick tabs when it is selected', () => {
  const { home, waiting, open } = waitingChats(8)
  const shelves = { ...input.shelves, open }
  const tabs = podQuickThreads(open, home, null)
  expect(podNeedsElsewhere({ ...input, rows: [], tabs, shelves })).toEqual({
    entries: [{ kind: 'chat-prompt', where: 'off-tab', thread: waiting[0] }],
    count: 1
  })

  const current = waiting[0]
  expect(
    podNeedsElsewhere({
      ...input,
      rows: [],
      tabs: podQuickThreads(open, current, null),
      shelves,
      currentItemsChatId: current.itemsChatId
    })
  ).toEqual({
    entries: [{ kind: 'chat-prompt', where: 'off-tab', thread: waiting[1] }],
    count: 1
  })
})

it('lists only the item when an off-tab waiting chat also has an item', () => {
  const { home, waiting, open } = waitingChats(8)
  const chat = waiting[0]
  const rows = [row(chat.itemsChatId)]
  const tabs = podQuickThreads(open, home, podNeedsYouCounts(rows))
  expect(podNeedsElsewhere({ ...input, rows, tabs, shelves: { ...input.shelves, open } })).toEqual({
    entries: [{ kind: 'item', where: 'off-tab', thread: chat, row: rows[0], landsInHome: false }],
    count: 1
  })
})

it('lists a waiting chat only once if both the open and hidden shelves include it', () => {
  const { home, waiting, open } = waitingChats(8)
  const hidden = { ...waiting[0], chatId: 'hidden-alias' }
  const shelves = { ...input.shelves, open, hidden: [hidden] }
  const tabs = podQuickThreads(open, home, null)
  expect(podNeedsElsewhere({ ...input, rows: [], tabs, shelves })).toEqual({
    entries: [{ kind: 'chat-prompt', where: 'hidden', thread: hidden }],
    count: 1
  })
})
