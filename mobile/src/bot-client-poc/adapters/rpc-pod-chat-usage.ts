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
// stream after the list answered), nor what a later answer selected or listed. A stream frame that
// can't be placed against a later list (the stream's old roster again: an update of it, or a whole
// snapshot going back to it) holds its provider and is placed by one `accounts.list` asked at once.
// Where a provider has two or more logins, the sheet compares them and may switch: one switch at a
// time across providers and never beside 今すぐ更新, the login in use moved only once the host's own
// answer names it (rpc-pod-chat-account-switch), and never while the stream is down nor while the
// provider is held (after a frame PodChat couldn't take, until a roster read since is in force; or
// while a frame waits to be placed). Each list carries a revision that moves whenever what a
// question before a switch relies on changes.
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
  type PodUsageListAnswer,
  type PodUsageRefreshFailure
} from './rpc-pod-chat-usage-read'
import { createPodUsageRefresh } from './rpc-pod-chat-usage-refresh'
import { createPodUsageRosters, type PodUsageSentMark } from './rpc-pod-chat-usage-roster'
import { createPodUsageStandIns } from './rpc-pod-chat-usage-standin'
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
export { POD_USAGE_FALLBACK_GAP_MS, POD_USAGE_FALLBACK_LIMIT } from './rpc-pod-chat-usage-standin'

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
    rosters: rosters.ask()
  }))
  /** The last answer taken (a stream frame or a list): when a roster moves on its own, its
   *  readings are read again under the rosters in force. */
  let lastWire: PodUsageWire | null = null
  let stopStream: (() => void) | null = null
  /** Moves each time the stream opens or closes, so a closed stream's late frames are dropped. */
  let streamEpoch = 0
  /** The stream is open and delivering: no error since it opened. A frame PodChat couldn't take
   *  doesn't stop it; it holds the rosters instead. */
  let streamUp = false
  const revisions: Record<PodUsageProviderId, number> = { claude: 0, chatgpt: 0, gemini: 0 }
  const marks: Record<PodUsageProviderId, string | null> = {
    claude: null,
    chatgpt: null,
    gemini: null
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
   *  the host's roster behind it), or for every list when `all` (a frame PodChat couldn't take);
   *  each list is held while its provider's roster isn't settled. */
  const revise = (providers: readonly PodUsageProvider[], all = false) =>
    providers.map((provider) => {
      const mark = [
        podUsageRosterMark(provider.accounts),
        rosters.markOf(provider.id),
        provider.id === 'gemini' ? gemini.mark() : ''
      ].join('\n')
      if (all || mark !== marks[provider.id]) {
        marks[provider.id] = mark
        revisions[provider.id] += 1
      }
      return provider.accounts
        ? {
            ...provider,
            accounts: {
              ...provider.accounts,
              revision: revisions[provider.id],
              held: !rosters.trusted(provider.id)
            }
          }
        : provider
    })

  /** Shows the merged usage; a login no longer listed takes its key with it. */
  const show = (providers: readonly PodUsageProvider[]) => {
    for (const id of POD_USAGE_PROVIDERS) {
      const shown = providers.find((provider) => provider.id === id)
      keys.retain(id, new Set(shown?.accounts?.list.map((account) => account.key)))
    }
    emit({ status: 'ready', usage: { providers: revise(providers) }, live: streamUp })
    standIns.place()
  }

  /** The rosters moved without new readings: the last readings, read again under them. */
  const reread = () => {
    if (lastWire) {
      show(merge.takeRoster(projectPodUsage(rosters.compose(lastWire), context())))
    }
  }

  // Gemini's saved logins arrive apart from the snapshots: what they say moves its roster only.
  const gemini = createPodGeminiLogins(client, capabilities, {
    ask: rosters.ask,
    onList: (listed, asked) => {
      rosters.takeGemini(listed, asked)
      reread()
    }
  })

  const takeStream = (wire: PodUsageWire) => {
    gemini.noteSnapshot(wire)
    const taken = rosters.takeStream(wire)
    lastWire = wire
    streamUp = true
    show(merge.takeStream(projectPodUsage(taken.wire, context()), taken.current))
  }

  const takeList = (answer: PodUsageListAnswer) => {
    gemini.noteSnapshot(answer.wire)
    const taken = rosters.takeList(answer.wire, answer.ticket.rosters)
    lastWire = answer.wire
    show(merge.takeList(projectPodUsage(taken.wire, context()), answer.ticket, taken.current))
  }

  const onSelected = (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => {
    const taken = rosters.takeSelected(provider, roster, sent)
    if (taken) {
      reread()
    }
    return taken
  }

  const onGeminiSelected = (selected: AntigravityAccountState, sent: PodUsageSentMark) => {
    if (!rosters.takeGemini(selected, sent.at, sent.stream)) {
      return false
    }
    gemini.replace(selected, client.getGeneration?.(), sent.at)
    reread()
    return true
  }

  /** A frame PodChat couldn't take: every roster held until one read since is in force, and every
   *  pending question withdrawn. */
  const distrust = (kind: 'refused' | 'unreadable') => {
    rosters.invalidated(kind)
    const providers = state.usage?.providers
    if (providers) {
      emit({ usage: { providers: revise(providers, true) } })
    }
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

  const standIns = createPodUsageStandIns({
    client,
    reader,
    listening: () => listeners.size > 0,
    epoch: () => streamEpoch,
    doubted: () => rosters.doubted() !== null,
    switching: () => switching.busy(),
    takeList,
    failedWithNothing
  })

  const openStream = () => {
    streamEpoch += 1
    const epoch = streamEpoch
    streamUp = true
    standIns.goodFrame()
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
          distrust('unreadable')
          standIns.readInstead()
          return
        }
        standIns.goodFrame()
        takeStream(wire)
      },
      onInvalidSnapshot: () => {
        if (epoch === streamEpoch) {
          distrust('refused')
          standIns.readInstead()
        }
      },
      onStreamError: () => {
        if (epoch === streamEpoch) {
          // Not opened again here: the screen opens it the next time it comes back or reconnects.
          streamUp = false
          emit({ live: false })
          standIns.readInstead()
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
    standIns.stop()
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
    mark: rosters.mark,
    inUse: rosters.inUse,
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
    /** A frame that arrived while a switch ran waits to be placed until it is done. */
    switchUsageAccount: (provider: PodUsageProviderId, accountKey: string, revision: number) =>
      switching.switchUsageAccount(provider, accountKey, revision).finally(standIns.place)
  }
}
