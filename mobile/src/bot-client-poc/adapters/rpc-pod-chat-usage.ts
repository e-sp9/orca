// The host's AI usage for PodChat. One `accounts.subscribe` stream per host while a screen listens
// (the official decoder reads it), shared by every listener and closed with the last one, so the
// desktop never keeps polling for a phone that went to the background. A snapshot the official
// decoder refuses whole (one provider's value out of its range) is read once more through PodChat's
// own typed `accounts.list`, whose per-provider reading keeps the providers that are fine.
// 今すぐ更新 asks the host to fetch again, one request at a time and then not again for a while:
// a forced fetch skips the providers' Retry-After, and Claude's usage endpoint limits callers hard.
// A late `accounts.list` answer never rolls back what the stream delivered meanwhile (Antigravity
// is read on its own lane and arrives on the stream after the list answered), nor what a later list
// selected. Where a provider has two or more logins, the sheet compares them and may switch: one
// switch at a time across providers and never beside 今すぐ更新, the login in use moved only once
// the host's own snapshot shows it (rpc-pod-chat-account-switch).
import { subscribeAccountsSnapshots } from '../../accounts/accounts-snapshot-stream'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  POD_USAGE_EMPTY_STATE,
  POD_USAGE_PROVIDERS,
  type PodUsageProvider,
  type PodUsageRefreshOutcome,
  type PodUsageState
} from '../core/pod-usage-model'
import { createPodGeminiLogins } from './rpc-pod-chat-usage-gemini'
import { createPodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import { createPodUsageMerge } from './rpc-pod-chat-usage-merge'
import { projectPodUsage } from './rpc-pod-chat-usage-projection'
import {
  createPodUsageListReader,
  podUsageFailureReason,
  type PodUsageListAnswer,
  type PodUsageRefreshFailure
} from './rpc-pod-chat-usage-read'
import { createPodUsageSwitching } from './rpc-pod-chat-usage-switching'
import { PodUsageWireSchema, type PodUsageWire } from './rpc-pod-chat-usage-wire'

export { podUsageFailureReason, podUsageRead } from './rpc-pod-chat-usage-read'
export { POD_USAGE_STALE_READ_GAP_MS } from './rpc-pod-chat-usage-switching'

/** After a 今すぐ更新, the next one waits this long. */
export const POD_USAGE_REFRESH_COOLDOWN_MS = 30_000
export const POD_USAGE_REFRESH_TIMEOUT_MS = 60_000
/** The least time between two reads that stand in for a stream snapshot PodChat couldn't take. */
export const POD_USAGE_FALLBACK_GAP_MS = 60_000
/** Stand-in reads in a row without a good snapshot between them, before PodChat waits for one. */
export const POD_USAGE_FALLBACK_LIMIT = 3
const FALLBACK_TIMEOUT_MS = 20_000

type Timer = ReturnType<typeof setTimeout>

export function createRpcPodChatUsage(
  client: RpcClient,
  /** The host's runtime capabilities, read at each use (Gemini's logins need two). */
  capabilities: () => readonly string[] = () => []
) {
  const listeners = new Set<(state: PodUsageState) => void>()
  let state: PodUsageState = POD_USAGE_EMPTY_STATE
  const merge = createPodUsageMerge()
  const keys = createPodUsageAccountKeys()
  const reader = createPodUsageListReader(client, merge.ticket)
  let lastWire: PodUsageWire | null = null
  let stopStream: (() => void) | null = null
  /** Moves each time the stream opens or closes, so a closed stream's late frames are dropped. */
  let streamEpoch = 0
  let refreshing: Promise<PodUsageRefreshOutcome> | null = null
  let cooldownTimer: Timer | null = null
  const fallback: { running: boolean; lastAt: number; inARow: number; timer: Timer | null } = {
    running: false,
    lastAt: -Infinity,
    inARow: 0,
    timer: null
  }

  const emit = (next: Partial<PodUsageState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) {
      listener(state)
    }
  }

  const context = () => ({
    keyFor: keys.issuer(client.getGeneration?.()),
    gemini: gemini.current()
  })

  const project = (wire: PodUsageWire) => {
    lastWire = wire
    gemini.noteSnapshot(wire)
    return projectPodUsage(wire, context())
  }

  /** Shows the merged usage; a login no longer listed takes its key with it. */
  const show = (providers: readonly PodUsageProvider[], extra: Partial<PodUsageState> = {}) => {
    for (const id of POD_USAGE_PROVIDERS) {
      const shown = providers.find((provider) => provider.id === id)
      keys.retain(id, new Set(shown?.accounts?.list.map((account) => account.key)))
    }
    emit({ status: 'ready', usage: { providers }, ...extra })
  }

  // Gemini's saved logins arrive apart from the snapshots: they change the lists only.
  const gemini = createPodGeminiLogins(client, capabilities, () => {
    const providers = lastWire ? merge.takeAccounts(projectPodUsage(lastWire, context())) : null
    if (providers) {
      show(providers)
    }
  })

  const takeList = (answer: PodUsageListAnswer) => {
    show(merge.takeList(project(answer.wire), answer.ticket))
  }

  const readWire = (value: unknown): PodUsageWire | null => {
    const parsed = PodUsageWireSchema.safeParse(value)
    return parsed.success ? parsed.data : null
  }

  /** With nothing read yet, a host that refuses or an answer PodChat can't read is said once; a
   *  timeout or a lost link leaves the sheet waiting, as the stream may still answer. */
  const failedWithNothing = (reason: PodUsageRefreshFailure) => {
    if (state.usage !== null) {
      return
    }
    if (reason === 'unsupported' || reason === 'refused') {
      emit({ status: 'unavailable' })
    } else if (reason === 'unreadable') {
      emit({ status: 'unreadable' })
    }
  }

  /** Stands in for a snapshot the stream couldn't give: at most once a minute, a few in a row. */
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
    if (listeners.size === 0 || client.getState() !== 'connected') {
      return
    }
    fallback.running = true
    fallback.lastAt = Date.now()
    fallback.inARow += 1
    const epoch = streamEpoch
    void reader
      .request({ refreshUsage: false, refreshStaleUsage: true }, FALLBACK_TIMEOUT_MS)
      .then((answer) => {
        if (answer && epoch === streamEpoch) {
          takeList(answer)
        }
      })
      .catch((error: unknown) => {
        if (epoch === streamEpoch) {
          failedWithNothing(podUsageFailureReason(error, client.getState() === 'connected'))
        }
      })
      .finally(() => {
        fallback.running = false
      })
  }

  const openStream = () => {
    streamEpoch += 1
    const epoch = streamEpoch
    fallback.inARow = 0
    stopStream = subscribeAccountsSnapshots(client, {
      onSnapshot: (snapshot) => {
        if (epoch !== streamEpoch) {
          return
        }
        const wire = readWire(snapshot)
        if (!wire) {
          readInstead()
          return
        }
        fallback.inARow = 0
        show(merge.takeStream(project(wire)), { live: true })
      },
      onInvalidSnapshot: () => {
        if (epoch === streamEpoch) {
          readInstead()
        }
      },
      onStreamError: () => {
        if (epoch === streamEpoch) {
          // Not opened again here: the screen opens it the next time it comes back or reconnects.
          emit({ live: false })
          readInstead()
        }
      }
    })
  }

  const closeStream = () => {
    streamEpoch += 1
    stopStream?.()
    stopStream = null
    gemini.stop()
    if (fallback.timer !== null) {
      clearTimeout(fallback.timer)
      fallback.timer = null
    }
    state = { ...state, live: false }
  }

  const finishRefresh = (outcome: PodUsageRefreshOutcome) => {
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

  const runRefresh = async (): Promise<PodUsageRefreshOutcome> => {
    emit({ refresh: { ...state.refresh, running: true, availableAt: null } })
    try {
      const answer = await reader.request(
        { refreshUsage: true, displayedAccounts: ['claude', 'codex'] },
        POD_USAGE_REFRESH_TIMEOUT_MS
      )
      if (!answer) {
        return { status: 'failed', reason: 'connection-changed' }
      }
      takeList(answer)
      return { status: 'ok' }
    } catch (error) {
      const reason = podUsageFailureReason(error, client.getState() === 'connected')
      failedWithNothing(reason)
      return { status: 'failed', reason }
    }
  }

  const switching = createPodUsageSwitching({
    client,
    keys,
    gemini,
    reader,
    state: () => state,
    emit,
    refreshing: () => refreshing !== null,
    listening: () => listeners.size > 0,
    takeList
  })

  return {
    /** The usage as it stands now, then each change; the first listener opens the stream. */
    subscribeUsage(listener: (next: PodUsageState) => void): () => void {
      listeners.add(listener)
      listener(state)
      if (listeners.size === 1) {
        openStream()
      }
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) {
          closeStream()
        }
      }
    },
    /** 今すぐ更新: one request however often it is pressed, then a pause before the next. */
    refreshUsage(): Promise<PodUsageRefreshOutcome> {
      if (refreshing) {
        return refreshing
      }
      if (switching.busy()) {
        return Promise.resolve({ status: 'failed', reason: 'busy' })
      }
      if (state.refresh.availableAt !== null && Date.now() < state.refresh.availableAt) {
        return Promise.resolve({ status: 'failed', reason: 'cooldown' })
      }
      if (client.getState() !== 'connected') {
        return Promise.resolve({ status: 'failed', reason: 'offline' })
      }
      if (cooldownTimer !== null) {
        clearTimeout(cooldownTimer)
        cooldownTimer = null
      }
      refreshing = runRefresh().then((outcome) => {
        refreshing = null
        finishRefresh(outcome)
        return outcome
      })
      return refreshing
    },
    readStaleUsage: switching.readStaleUsage,
    switchUsageAccount: switching.switchUsageAccount
  }
}
