import { afterEach, expect, it, vi } from 'vitest'
import { createPodImageCache } from './pod-image-cache'
import { createPodImageViewport } from './pod-image-viewport'

afterEach(() => {
  vi.useRealTimers()
})

it('keeps a distant image idle until it comes within one uncovered screen', async () => {
  vi.useFakeTimers()
  const viewport = createPodImageViewport()
  viewport.cover(100, 100)
  const starts: string[] = []
  const read = createPodImageCache('h')(
    {
      readImage: async (path) => {
        starts.push(path)
        return path
      }
    },
    null,
    'chat'
  )
  const signal = new AbortController().signal
  let result: Promise<string | null> | undefined
  const stop = viewport.watch(
    (report) => report(400, 150),
    (active) => {
      if (active) {
        result = read('past', signal)
      }
    }
  )
  viewport.measure()
  const move = (offsetY: number) =>
    viewport.move({ contentHeight: 5000, viewportHeight: 800, offsetY })
  move(4200)
  move(1049)
  move(1050)
  vi.runAllTimers()
  expect(result).toBeUndefined()
  move(1049)
  vi.runAllTimers()
  expect(await result).toBe('past')
  move(300)
  await result
  stop()
  expect(starts).toEqual(['past'])
})

it('shares reads, promotes a tapped image and drops abandoned work before admission', async () => {
  const started: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const read = createPodImageCache('h')(
    {
      readImage: async (path, _workspace, signal) => {
        started.push(path)
        await gate
        return signal?.aborted ? null : path
      }
    },
    null,
    'chat'
  )
  const stay = new AbortController().signal
  const leave = new AbortController()
  const active = [read('a', leave.signal), read('b', stay)]
  const shared = read('a', stay)
  const skipped = read('passed', leave.signal)
  const waiting = read('ahead', stay)
  const thumbnail = read('tap', stay)
  const viewer = read('tap', stay, false, 0)
  await Promise.resolve()
  expect(started).toEqual(['a', 'b'])
  leave.abort()
  release()
  expect(await Promise.all([...active, shared, skipped, waiting, thumbnail, viewer])).toEqual([
    null,
    'b',
    'a',
    null,
    'ahead',
    'tap',
    'tap'
  ])
  expect(started).toEqual(['a', 'b', 'tap', 'ahead'])
})

it('rejects failed and undecodable results and ignores a late cancelled reply', async () => {
  let finish!: (value: string) => void
  const pending = new Promise<string>((resolve) => {
    finish = resolve
  })
  const replies = [pending, Promise.resolve(null), Promise.resolve('broken'), Promise.resolve('ok')]
  const read = createPodImageCache('h')(
    { readImage: async () => replies.shift() ?? null },
    null,
    'chat'
  )
  const old = new AbortController()
  const signal = new AbortController().signal
  const abandoned = read('a', old.signal)
  await Promise.resolve()
  old.abort()
  expect(await read('a', signal)).toBeNull()
  expect(await read('a', signal)).toBe('broken')
  read.discard('a', 'broken')
  expect(await read('a', signal)).toBe('ok')
  finish('stale')
  expect(await abandoned).toBeNull()
  expect(read.cached('a')).toBe('ok')
})

it('expires from the first successful read and isolates overlapping host and chat paths', async () => {
  vi.useFakeTimers()
  let reads = 0
  const host = { readImage: async () => String(++reads) }
  const bind = createPodImageCache('a')
  const read = bind(host, null, 'chat')
  const signal = new AbortController().signal
  expect(await read('x', signal)).toBe('1')
  expect(await bind(host, null, 'other')('x', signal)).toBe('2')
  expect(await createPodImageCache('b')(host, null, 'chat')('x', signal)).toBe('3')
  vi.advanceTimersByTime(1199999)
  const back = bind(host, null, 'chat')
  expect(back.cached('x')).toBe('1')
  expect(await back('x', signal)).toBe('1')
  vi.advanceTimersByTime(1)
  expect(back.cached('x')).toBeNull()
  expect(await back('x', signal)).toBe('4')
})

it.each([
  { count: 2, bytes: 5000 },
  { count: 64, bytes: 500 }
])('evicts the least recently used entry at %o', async (limits) => {
  let reads = 0
  const read = createPodImageCache('h', { ...limits, ttl: 60000 })(
    {
      readImage: async () => String(++reads).repeat(90)
    },
    null,
    'c'
  )
  const signal = new AbortController().signal
  for (const path of ['a', 'b', 'a', 'c']) {
    await read(path, signal)
  }
  expect(read.cached('a')).toBe('1'.repeat(90))
  expect(read.cached('b')).toBeNull()
  expect(await read('b', signal)).toBe('4'.repeat(90))
})
