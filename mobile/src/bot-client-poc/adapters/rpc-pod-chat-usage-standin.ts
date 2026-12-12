// The usage adapter's own `accounts.list` reads in place of what the stream couldn't settle:
// - A stand-in for a frame PodChat couldn't take: at most once a minute and a few in a row without
//   a good frame between them, then PodChat waits for one (or for the sheet's read or 今すぐ更新).
// - A read that places a frame the rosters couldn't (the stream's old roster again where a later
//   list shows another): one at a time, asked at once, never while a switch runs (its own read back
//   comes after its answer). If it fails, the provider stays held until the next frame, the sheet's
//   own read or 今すぐ更新.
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
const FALLBACK_TIMEOUT_MS = 20_000
const PLACE_TIMEOUT_MS = 20_000

type Timer = ReturnType<typeof setTimeout>

export function createPodUsageStandIns(deps: {
  client: RpcClient
  reader: PodUsageListReader
  /** A screen listens. */
  listening: () => boolean
  /** The stream there is now: a stand-in asked for another is dropped. */
  epoch: () => number
  /** A frame waits to be placed. */
  doubted: () => boolean
  /** A switch is on its way. */
  switching: () => boolean
  takeList: (answer: PodUsageListAnswer) => void
  failedWithNothing: (reason: PodUsageRefreshFailure) => void
}) {
  const { client, reader } = deps
  const fallback: { running: boolean; lastAt: number; inARow: number; timer: Timer | null } = {
    running: false,
    lastAt: -Infinity,
    inARow: 0,
    timer: null
  }
  let placing = false

  const connected = () => deps.listening() && client.getState() === 'connected'

  const readInstead = () => {
    if (
      fallback.running ||
      fallback.timer !== null ||
      fallback.inARow >= POD_USAGE_FALLBACK_LIMIT
    ) {
      return
    }
    const wait = fallback.lastAt + POD_USAGE_FALLBACK_GAP_MS - Date.now()
    if (wait > 0) {
      fallback.timer = setTimeout(() => {
        fallback.timer = null
        readInstead()
      }, wait)
      return
    }
    if (!connected()) {
      return
    }
    fallback.running = true
    fallback.lastAt = Date.now()
    fallback.inARow += 1
    const epoch = deps.epoch()
    void reader
      .request({ refreshUsage: false, refreshStaleUsage: true }, FALLBACK_TIMEOUT_MS)
      .then((answer) => {
        if (answer && epoch === deps.epoch()) {
          deps.takeList(answer)
        }
      })
      .catch((error: unknown) => {
        if (epoch === deps.epoch()) {
          deps.failedWithNothing(podUsageFailureReason(error, client.getState() === 'connected'))
        }
      })
      .finally(() => {
        fallback.running = false
      })
  }

  return {
    /** Stands in for a snapshot the stream couldn't give. */
    readInstead,
    /** A good frame: the count of stand-ins in a row starts again. */
    goodFrame() {
      fallback.inARow = 0
    },
    /** A frame waits to be placed: one list asked after it says which roster is the host's. */
    place() {
      if (placing || deps.switching() || !deps.doubted() || !connected()) {
        return
      }
      placing = true
      void reader.request({ refreshUsage: false }, PLACE_TIMEOUT_MS).then(
        (answer) => {
          placing = false
          if (answer) {
            deps.takeList(answer)
          }
        },
        () => {
          placing = false
        }
      )
    },
    stop() {
      if (fallback.timer !== null) {
        clearTimeout(fallback.timer)
        fallback.timer = null
      }
    }
  }
}
