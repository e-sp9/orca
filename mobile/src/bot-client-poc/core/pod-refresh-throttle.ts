// Notices of what changed on the host, thinned to reads: the bots notices name in a burst are read
// together, at most once a second, and a notice naming no bot reads every one. Kept free of React and
// of timers it doesn't own, so the pacing is tested with a fake clock.

/** The bots to read: their ids, or null for every bot. */
export type PodRefreshTargets = ReadonlySet<string> | null

export type PodRefreshThrottle = {
  /** Notes bots to read (null: every bot); the read goes out at the next allowed moment. */
  notify: (botIds: readonly string[] | null) => void
  /** Drops what waits and stops the timer. */
  stop: () => void
}

export function createPodRefreshThrottle<Timer>(options: {
  /** The least time between two reads. */
  gapMs: number
  now: () => number
  setTimer: (run: () => void, ms: number) => Timer
  clearTimer: (timer: Timer) => void
  read: (targets: PodRefreshTargets) => void
}): PodRefreshThrottle {
  let pending: Set<string> | null | undefined
  let timer: Timer | null = null
  let lastRead = Number.NEGATIVE_INFINITY
  let stopped = false

  const flush = () => {
    timer = null
    if (stopped || pending === undefined) {
      return
    }
    const targets = pending
    pending = undefined
    lastRead = options.now()
    options.read(targets)
  }

  return {
    notify(botIds) {
      if (stopped) {
        return
      }
      if (botIds === null || pending === null) {
        pending = null
      } else {
        const next: Set<string> = pending ?? new Set<string>()
        botIds.forEach((id) => next.add(id))
        if (next.size === 0) {
          return
        }
        pending = next
      }
      if (timer === null) {
        // A burst in one moment goes out together; a read just made waits out its gap.
        const wait = Math.max(0, lastRead + options.gapMs - options.now())
        timer = options.setTimer(flush, wait)
      }
    },
    stop() {
      stopped = true
      pending = undefined
      if (timer !== null) {
        options.clearTimer(timer)
        timer = null
      }
    }
  }
}
