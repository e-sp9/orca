// 今すぐ更新: one forced read however often it is pressed, never beside a switch, and then not
// again for a while: a forced fetch skips the providers' Retry-After, and Claude's usage endpoint
// limits callers hard. A timeout or an answer PodChat couldn't read pauses it too, as the host may
// still be fetching. One asked on a stream since closed is thrown away however it ended (answered,
// unreadable, timed out): it is said as the stream having changed, never done, and the stream
// there is now may be read at once.
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodUsageRefreshOutcome, PodUsageState } from '../core/pod-usage-model'
import {
  podUsageFailureReason,
  type PodUsageListAnswer,
  type PodUsageListReader,
  type PodUsageRefreshFailure
} from './rpc-pod-chat-usage-read'

/** After a 今すぐ更新, the next one waits this long. */
export const POD_USAGE_REFRESH_COOLDOWN_MS = 30_000
export const POD_USAGE_REFRESH_TIMEOUT_MS = 60_000

type Timer = ReturnType<typeof setTimeout>

export function createPodUsageRefresh(deps: {
  client: RpcClient
  reader: PodUsageListReader
  state: () => PodUsageState
  emit: (next: Partial<PodUsageState>) => void
  /** Takes a list's answer: false when it was asked on a stream since closed. */
  takeList: (answer: PodUsageListAnswer) => boolean
  /** The stream there is now: a failure of a read asked on another says nothing of this one. */
  stream: () => number
  /** A failure with nothing read yet, said once. */
  failedWithNothing: (reason: PodUsageRefreshFailure) => void
  /** A switch is on its way. */
  switching: () => boolean
  /** The read started or ended: what the sheet says of a held list may have changed. */
  readsMoved: () => void
}) {
  const { client, emit } = deps
  let refreshing: Promise<PodUsageRefreshOutcome> | null = null
  let cooldownTimer: Timer | null = null

  const finish = (outcome: PodUsageRefreshOutcome) => {
    const pause =
      outcome.status === 'ok' || outcome.reason === 'timeout' || outcome.reason === 'unreadable'
    const refresh = { running: false, lastResult: outcome.status }
    emit({
      refresh: {
        ...refresh,
        availableAt: pause ? Date.now() + POD_USAGE_REFRESH_COOLDOWN_MS : null
      }
    })
    if (pause) {
      cooldownTimer = setTimeout(() => {
        cooldownTimer = null
        emit({ refresh: { ...refresh, availableAt: null } })
      }, POD_USAGE_REFRESH_COOLDOWN_MS)
    }
  }

  const run = async (): Promise<PodUsageRefreshOutcome> => {
    emit({ refresh: { ...deps.state().refresh, running: true, availableAt: null } })
    const stream = deps.stream()
    try {
      const answer = await deps.reader.request(
        { refreshUsage: true, displayedAccounts: ['claude', 'codex'] },
        POD_USAGE_REFRESH_TIMEOUT_MS
      )
      if (!answer || !deps.takeList(answer)) {
        return { status: 'failed', reason: 'connection-changed' }
      }
      return { status: 'ok' }
    } catch (error) {
      if (deps.stream() !== stream) {
        return { status: 'failed', reason: 'connection-changed' }
      }
      const reason = podUsageFailureReason(error, client.getState() === 'connected')
      deps.failedWithNothing(reason)
      return { status: 'failed', reason }
    }
  }

  return {
    running: () => refreshing !== null,
    refreshUsage(): Promise<PodUsageRefreshOutcome> {
      if (refreshing) {
        return refreshing
      }
      if (deps.switching()) {
        return Promise.resolve({ status: 'failed', reason: 'busy' })
      }
      const availableAt = deps.state().refresh.availableAt
      if (availableAt !== null && Date.now() < availableAt) {
        return Promise.resolve({ status: 'failed', reason: 'cooldown' })
      }
      if (client.getState() !== 'connected') {
        return Promise.resolve({ status: 'failed', reason: 'offline' })
      }
      if (cooldownTimer !== null) {
        clearTimeout(cooldownTimer)
        cooldownTimer = null
      }
      refreshing = run().then((outcome) => {
        refreshing = null
        finish(outcome)
        deps.readsMoved()
        return outcome
      })
      deps.readsMoved()
      return refreshing
    }
  }
}
