// The host's AI usage for PodChat. One `accounts.subscribe` stream per host while a screen listens
// (the official decoder reads it), shared by every listener and closed with the last one, so the
// desktop never keeps polling for a phone that went to the background. A snapshot the official
// decoder refuses whole (one provider's value out of its range) is read once more through PodChat's
// own typed `accounts.list`, whose per-provider reading keeps the providers that are fine.
// 今すぐ更新 asks the host to fetch again, one request at a time and then not again for a while:
// a forced fetch skips the providers' Retry-After, and Claude's usage endpoint limits callers hard.
// Who is listed and in use follows the order things happened in (rpc-pod-chat-usage-roster), each
// reading its own time (rpc-pod-chat-usage-merge): a late `accounts.list` answer never rolls back
// what the stream delivered meanwhile (Antigravity is read on its own lane and arrives on the
// stream after the list answered), nor what a later answer selected or listed. Where a provider has
// two or more logins, the sheet compares them and may switch: one switch at a time across
// providers and never beside 今すぐ更新, the login in use moved only once the host's own answer
// names it (rpc-pod-chat-account-switch), and never while the stream is down or the last frame
// couldn't be read and nothing read since has replaced it. Each list carries a revision that moves
// whenever what a question before a switch relies on changes.
import { subscribeAccountsSnapshots } from '../../accounts/accounts-snapshot-stream'
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podUsageRosterMark } from '../core/pod-usage-accounts'
import {
  POD_USAGE_EMPTY_STATE,
  POD_USAGE_PROVIDERS,
  type PodUsageProvider,
  type PodUsageProviderId,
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
import { createPodUsageRefresh } from './rpc-pod-chat-usage-refresh'
import { createPodUsageRosters } from './rpc-pod-chat-usage-roster'
import { createPodUsageSwitching } from './rpc-pod-chat-usage-switching'
import {
  PodUsageWireSchema,
  type PodUsageRoster,
  type PodUsageWire
} from './rpc-pod-chat-usage-wire'

export { podUsageFailureReason, podUsageRead } from './rpc-pod-chat-usage-read'
export { POD_USAGE_STALE_READ_GAP_MS } from './rpc-pod-chat-usage-switching'

export {
  POD_USAGE_REFRESH_COOLDOWN_MS,
  POD_USAGE_REFRESH_TIMEOUT_MS
} from './rpc-pod-chat-usage-refresh'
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
  const rosters = createPodUsageRosters()
  const keys = createPodUsageAccountKeys()
  const reader = createPodUsageListReader(client, () => ({
    at: merge.at(),
    rosters: rosters.ticket()
  }))
  /** The last answer whose readings and rosters were all taken (a stream frame, or a list nothing
   *  overtook): a roster that moves on its own is read again over its readings. */
  let lastWire: PodUsageWire | null = null
  let stopStream: (() => void) | null = null
  /** Moves each time the stream opens or closes, so a closed stream's late frames are dropped. */
  let streamEpoch = 0
  /** The stream delivers (its last event was a frame, not an error). */
  let streamUp = false
  /** The rosters shown are the host's: false from a frame PodChat couldn't read until a frame or
   *  a list read since replaces them. */
  let rostersTrusted = true
  const revisions: Record<PodUsageProviderId, number> = { claude: 0, chatgpt: 0, gemini: 0 }
  const marks: Record<PodUsageProviderId, string | null> = {
    claude: null,
    chatgpt: null,
    gemini: null
  }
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
    markFor: keys.markFor,
    gemini: gemini.current()
  })

  /** Each list's revision moves where what a question relies on changed (what the list shows, or
   *  the host's roster behind it), or for every list when `all` (the host's rosters can't be
   *  trusted for now). */
  const revise = (providers: readonly PodUsageProvider[], all = false) =>
    providers.map((provider) => {
      const mark = `${podUsageRosterMark(provider.accounts)}\n${rosters.markOf(provider.id)}`
      if (all || mark !== marks[provider.id]) {
        marks[provider.id] = mark
        revisions[provider.id] += 1
      }
      return provider.accounts
        ? { ...provider, accounts: { ...provider.accounts, revision: revisions[provider.id] } }
        : provider
    })

  /** Shows the merged usage; a login no longer listed takes its key with it. */
  const show = (providers: readonly PodUsageProvider[], extra: Partial<PodUsageState> = {}) => {
    for (const id of POD_USAGE_PROVIDERS) {
      const shown = providers.find((provider) => provider.id === id)
      keys.retain(id, new Set(shown?.accounts?.list.map((account) => account.key)))
    }
    emit({
      status: 'ready',
      usage: { providers: revise(providers) },
      live: streamUp && rostersTrusted,
      ...extra
    })
  }

  /** The rosters moved without new readings: the last readings, read again under them. */
  const reread = () => {
    if (lastWire) {
      show(merge.takeRoster(projectPodUsage(rosters.compose(lastWire), context())))
    }
  }

  // Gemini's saved logins arrive apart from the snapshots: they move its roster only.
  const gemini = createPodGeminiLogins(client, capabilities, () => {
    rosters.noteGemini()
    reread()
  })

  const takeStream = (wire: PodUsageWire) => {
    gemini.noteSnapshot(wire)
    const taken = rosters.takeStream(wire)
    lastWire = wire
    streamUp = true
    rostersTrusted = true
    show(merge.takeStream(projectPodUsage(taken.wire, context()), taken.current))
  }

  const takeList = (answer: PodUsageListAnswer, keepRosterOf?: PodUsageProviderId) => {
    const taken = rosters.takeList(answer.wire, answer.ticket.rosters, keepRosterOf)
    if (taken.whole) {
      lastWire = answer.wire
      rostersTrusted = true
    }
    show(merge.takeList(projectPodUsage(taken.wire, context()), answer.ticket, taken.current))
  }

  const onSelected = (provider: 'claude' | 'chatgpt', roster: PodUsageRoster) => {
    rosters.takeSelected(provider, roster)
    reread()
  }

  const onGeminiSelected = (selected: AntigravityAccountState) => {
    if (gemini.replace(selected, client.getGeneration?.())) {
      rosters.takeGeminiSelected(selected)
      reread()
    }
  }

  /** A frame PodChat couldn't take: no switch until the host's rosters are read again, and every
   *  pending question withdrawn. */
  const distrust = () => {
    rostersTrusted = false
    const providers = state.usage?.providers
    emit(
      providers ? { live: false, usage: { providers: revise(providers, true) } } : { live: false }
    )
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
    // A new stream: keys issued before name nothing, and its first frame says every roster anew.
    keys.restart()
    rosters.streamOpened()
    merge.streamOpened()
    stopStream = subscribeAccountsSnapshots(client, {
      onSnapshot: (snapshot) => {
        if (epoch !== streamEpoch) {
          return
        }
        const wire = readWire(snapshot)
        if (!wire) {
          distrust()
          readInstead()
          return
        }
        fallback.inARow = 0
        takeStream(wire)
      },
      onInvalidSnapshot: () => {
        if (epoch === streamEpoch) {
          distrust()
          readInstead()
        }
      },
      onStreamError: () => {
        if (epoch === streamEpoch) {
          // Not opened again here: the screen opens it the next time it comes back or reconnects.
          streamUp = false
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
    streamUp = false
    gemini.stop()
    if (fallback.timer !== null) {
      clearTimeout(fallback.timer)
      fallback.timer = null
    }
    state = { ...state, live: false }
  }

  const refresh = createPodUsageRefresh({
    client,
    reader,
    state: () => state,
    emit,
    takeList,
    failedWithNothing,
    switching: () => switching.busy()
  })

  const switching = createPodUsageSwitching({
    client,
    keys,
    gemini,
    reader,
    state: () => state,
    emit,
    refreshing: () => refresh.running(),
    listening: () => listeners.size > 0,
    takeList,
    onSelected,
    onGeminiSelected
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
    refreshUsage: refresh.refreshUsage,
    readStaleUsage: switching.readStaleUsage,
    switchUsageAccount: switching.switchUsageAccount
  }
}
