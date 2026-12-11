import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPodRefreshThrottle, type PodRefreshTargets } from './pod-refresh-throttle'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function throttle() {
  const reads: (string[] | null)[] = []
  const paced = createPodRefreshThrottle({
    gapMs: 1_000,
    now: Date.now,
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer),
    read: (targets: PodRefreshTargets) => reads.push(targets ? [...targets].sort() : null)
  })
  return { paced, reads }
}

it('reads a burst once, then waits a second before the next', () => {
  const { paced, reads } = throttle()
  paced.notify(['b1'])
  paced.notify(['b2', 'b1'])
  expect(reads).toEqual([])
  vi.advanceTimersByTime(0)
  expect(reads).toEqual([['b1', 'b2']])
  paced.notify(['b3'])
  vi.advanceTimersByTime(500)
  paced.notify(['b1'])
  expect(reads).toHaveLength(1)
  vi.advanceTimersByTime(500)
  expect(reads).toEqual([
    ['b1', 'b2'],
    ['b1', 'b3']
  ])
})

it('reads every bot once a notice names none', () => {
  const { paced, reads } = throttle()
  paced.notify(['b1'])
  paced.notify(null)
  paced.notify(['b2'])
  vi.advanceTimersByTime(0)
  expect(reads).toEqual([null])
})

it('drops an empty notice and stops for good', () => {
  const { paced, reads } = throttle()
  paced.notify([])
  vi.advanceTimersByTime(2_000)
  expect(reads).toEqual([])
  paced.notify(['b1'])
  paced.stop()
  vi.advanceTimersByTime(2_000)
  paced.notify(['b2'])
  vi.advanceTimersByTime(2_000)
  expect(reads).toEqual([])
})
