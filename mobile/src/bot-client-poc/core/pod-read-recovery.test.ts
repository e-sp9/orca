import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PodHostLink } from './pod-chat-model'
import {
  POD_READ_RETRY_DELAYS_MS,
  POD_SWITCH_INTERRUPTED,
  PodReadError,
  podLinkRenewed,
  podReadAgainIfSwitched,
  podReadFailure,
  podRetryRead
} from './pod-read-recovery'

const SWITCHED = 'RPC interrupted by connection migration'
const switched = (error: unknown) => error instanceof Error && error.message === SWITCHED

afterEach(() => {
  vi.useRealTimers()
})

describe('podRetryRead', () => {
  it('reads again after each short wait while a connection switch interrupts it', async () => {
    vi.useFakeTimers()
    let reads = 0
    const read = podRetryRead(
      async () => {
        reads += 1
        if (reads < 3) {
          throw new Error(SWITCHED)
        }
        return 'bots'
      },
      { retryable: switched }
    )
    expect(reads).toBe(1)
    await vi.advanceTimersByTimeAsync(POD_READ_RETRY_DELAYS_MS[0] ?? 0)
    expect(reads).toBe(2)
    await vi.advanceTimersByTimeAsync(POD_READ_RETRY_DELAYS_MS[1] ?? 0)
    await expect(read).resolves.toBe('bots')
    expect(reads).toBe(3)
  })

  it('gives up with the last error once its waits run out', async () => {
    let reads = 0
    await expect(
      podRetryRead(
        async () => {
          reads += 1
          throw new Error(SWITCHED)
        },
        { retryable: switched, delaysMs: [0, 0] }
      )
    ).rejects.toThrow(SWITCHED)
    expect(reads).toBe(3)
  })

  it('does not repeat any other failure', async () => {
    let reads = 0
    await expect(
      podRetryRead(
        async () => {
          reads += 1
          throw new Error('host refused')
        },
        { retryable: switched, delaysMs: [0, 0] }
      )
    ).rejects.toThrow('host refused')
    expect(reads).toBe(1)
  })

  it('stops waiting and repeating once the screen aborts', async () => {
    vi.useFakeTimers()
    const gone = new AbortController()
    let reads = 0
    const read = podRetryRead(
      async () => {
        reads += 1
        throw new Error(SWITCHED)
      },
      { retryable: switched, delaysMs: [10_000, 10_000], signal: gone.signal }
    )
    const settled = read.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(0)
    gone.abort()
    await expect(settled).resolves.toEqual(new Error(SWITCHED))
    expect(reads).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('podReadAgainIfSwitched', () => {
  it('reads a miss again only when the connection moved during the read', async () => {
    let epoch = 1
    let reads = 0
    const read = async () => {
      reads += 1
      if (reads === 1) {
        epoch += 1
        return null
      }
      return 'data:image/png;base64,AA'
    }
    await expect(
      podReadAgainIfSwitched(read, {
        missed: (uri) => uri === null,
        epoch: () => epoch,
        delaysMs: [0]
      })
    ).resolves.toBe('data:image/png;base64,AA')
    expect(reads).toBe(2)
  })

  it('keeps a miss on the same connection, and on a transport without epochs', async () => {
    let reads = 0
    const miss = async () => {
      reads += 1
      return null
    }
    await expect(
      podReadAgainIfSwitched(miss, { missed: (uri) => uri === null, epoch: () => 4 })
    ).resolves.toBeNull()
    await expect(
      podReadAgainIfSwitched(miss, { missed: (uri) => uri === null, epoch: () => undefined })
    ).resolves.toBeNull()
    expect(reads).toBe(2)
  })

  it('does not read again for a screen that left', async () => {
    let epoch = 1
    let reads = 0
    const gone = new AbortController()
    gone.abort()
    await expect(
      podReadAgainIfSwitched(
        async () => {
          reads += 1
          epoch += 1
          return null
        },
        { missed: (uri) => uri === null, epoch: () => epoch, delaysMs: [0], signal: gone.signal }
      )
    ).resolves.toBeNull()
    expect(reads).toBe(1)
  })
})

describe('podReadFailure', () => {
  it("shows an adapter's wording, and anything else as its own words", () => {
    expect(podReadFailure(new PodReadError(POD_SWITCH_INTERRUPTED, SWITCHED))).toEqual({
      reason: POD_SWITCH_INTERRUPTED,
      detail: SWITCHED
    })
    expect(podReadFailure(new Error(SWITCHED))).toEqual({ reason: null, detail: SWITCHED })
    expect(podReadFailure('nope')).toEqual({ reason: null, detail: null })
  })
})

describe('podLinkRenewed', () => {
  const link: PodHostLink = {
    hostId: 'h',
    name: 'desk',
    path: 'relay',
    state: 'connected',
    epoch: 1
  }

  it('renews on reconnecting and on a switch while connected', () => {
    expect(podLinkRenewed({ ...link, state: 'connecting' }, link)).toBe(true)
    expect(podLinkRenewed(link, { ...link, path: 'direct', epoch: 2 })).toBe(true)
    // A replacement Relay session: same path and state, a new connection.
    expect(podLinkRenewed(link, { ...link, epoch: 2 })).toBe(true)
  })

  it('does not renew on a repeat of the same link, or while it is down', () => {
    expect(podLinkRenewed(link, { ...link })).toBe(false)
    expect(podLinkRenewed(link, { ...link, state: 'connecting', epoch: 2 })).toBe(false)
    expect(podLinkRenewed({ ...link, epoch: undefined }, { ...link, epoch: undefined })).toBe(false)
  })
})
