// The usage adapter's own `accounts.list` reads in place of what the stream couldn't settle:
// - A stand-in for a frame PodChat couldn't take: at most once a minute and a few in a row without
//   a good frame between them, then PodChat waits for one (or for the sheet's read or 今すぐ更新).
//   One that ends while a roster still needs a read after the latest such frame (another failed
//   while it ran, or it failed itself) is followed by the next, at the same pace and within the
//   same count.
// - A read that places a frame or answer the rosters couldn't (the stream's roster and a later one
//   disagreeing): one at a time, asked at once, never while a switch runs (its own read back comes
//   after its answer). One that failed is tried again on its own only after a minute; the sheet
//   opening again or 今すぐ更新 reads at once.
// Each stream keeps its own pace and count: a read asked on a stream since closed (its answer is
// thrown away) never keeps the stream there is now from its own read, and whenever one ends, the
// stream there is now is read in turn where it still needs it.
// Whether either is on its way or waiting its turn is told, so the sheet can say a list it can't
// read again on its own couldn't be read, rather than that it is being read.
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  podUsageFailureReason,
  type PodUsageListAnswer,
  type PodUsageListReader,
  type PodUsageRefreshFailure
} from './rpc-pod-chat-usage-read'

/** The least time between two reads that stand in for a stream snapshot PodChat couldn't take. */
export const POD_USAGE_FALLBACK_GAP_MS = 60_000
/** Stand-in reads in a row without a good snapshot between them, before PodChat waits for one. */
export const POD_USAGE_FALLBACK_LIMIT = 3
/** After a read placing a frame failed, the next one on its own waits this long. */
export const POD_USAGE_PLACE_RETRY_MS = 60_000
const FALLBACK_TIMEOUT_MS = 20_000
const PLACE_TIMEOUT_MS = 20_000

type Timer = ReturnType<typeof setTimeout>

export function createPodUsageStandIns(deps: {
  client: RpcClient
  reader: PodUsageListReader
  /** A screen listens. */
  listening: () => boolean
  /** The stream there is now: a stand-in's failure asked on another says nothing. */
  epoch: () => number
  /** A frame or answer waits to be placed. */
  doubted: () => boolean
  /** A roster still needs a read after the last frame PodChat couldn't take. */
  unread: () => boolean
  /** A switch is on its way. */
  switching: () => boolean
  takeList: (answer: PodUsageListAnswer) => void
  failedWithNothing: (reason: PodUsageRefreshFailure) => void
  /** A read started, ended or waits its turn (or none can start): what the sheet says of a held
   *  list may have changed. */
  readsMoved: () => void
}) {
  const { client, reader } = deps
  /** `running`: the stream the stand-in on its way was asked on; null when none is. */
  const fallback: {
    running: number | null
    lastAt: number
    inARow: number
    timer: Timer | null
  } = {
    running: null,
    lastAt: -Infinity,
    inARow: 0,
    timer: null
  }
  const placing: { running: number | null; failedAt: number } = {
    running: null,
    failedAt: -Infinity
  }

  const connected = () => deps.listening() && client.getState() === 'connected'

  const readInstead = () => {
    if (fallback.running === deps.epoch() || fallback.timer !== null) {
      return
    }
    if (fallback.inARow >= POD_USAGE_FALLBACK_LIMIT) {
      deps.readsMoved()
      return
    }
    const wait = fallback.lastAt + POD_USAGE_FALLBACK_GAP_MS - Date.now()
    if (wait > 0) {
      fallback.timer = setTimeout(() => {
        fallback.timer = null
        readInstead()
      }, wait)
      deps.readsMoved()
      return
    }
    if (!connected()) {
      return
    }
    const epoch = deps.epoch()
    fallback.running = epoch
    fallback.lastAt = Date.now()
    fallback.inARow += 1
    void reader
      .request({ refreshUsage: false, refreshStaleUsage: true }, FALLBACK_TIMEOUT_MS)
      .then((answer) => {
        if (answer) {
          deps.takeList(answer)
        }
      })
      .catch((error: unknown) => {
        if (epoch === deps.epoch()) {
          deps.failedWithNothing(podUsageFailureReason(error, client.getState() === 'connected'))
        }
      })
      .finally(() => {
        if (fallback.running === epoch) {
          fallback.running = null
        }
        // The stream there is now, this one or one opened since, still needs a read.
        if (deps.unread()) {
          readInstead()
        }
        deps.readsMoved()
      })
    deps.readsMoved()
  }

  /** One list asked now to place what waits: on its own (only while something waits, and not
   *  within a minute of one that failed), or `now` because the sheet asked (whatever holds it). */
  const place = (now = false) => {
    if (placing.running === deps.epoch() || deps.switching() || !connected()) {
      return
    }
    if (!now && (!deps.doubted() || Date.now() - placing.failedAt < POD_USAGE_PLACE_RETRY_MS)) {
      return
    }
    const epoch = deps.epoch()
    placing.running = epoch
    void reader
      .request({ refreshUsage: false }, PLACE_TIMEOUT_MS)
      .then(
        (answer) => {
          if (epoch === deps.epoch()) {
            placing.failedAt = -Infinity
          }
          if (answer) {
            deps.takeList(answer)
          }
        },
        () => {
          if (epoch === deps.epoch()) {
            placing.failedAt = Date.now()
          }
        }
      )
      .finally(() => {
        if (placing.running === epoch) {
          placing.running = null
        }
        deps.readsMoved()
      })
    deps.readsMoved()
  }

  return {
    /** Stands in for a snapshot the stream couldn't give. */
    readInstead,
    /** A good frame: the count of stand-ins in a row starts again. */
    goodFrame() {
      fallback.inARow = 0
    },
    /** A stream opened: its reads keep their own pace and count, whatever the last one asked. */
    opened() {
      fallback.lastAt = -Infinity
      fallback.inARow = 0
      placing.failedAt = -Infinity
    },
    place,
    /** A read of the adapter's own for the stream there is now is on its way or waiting its turn. */
    due: () =>
      fallback.running === deps.epoch() ||
      fallback.timer !== null ||
      placing.running === deps.epoch(),
    stop() {
      if (fallback.timer !== null) {
        clearTimeout(fallback.timer)
        fallback.timer = null
      }
    }
  }
}
