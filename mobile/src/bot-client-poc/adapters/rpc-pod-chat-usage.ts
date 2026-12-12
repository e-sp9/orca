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
// stream after the list answered), nor what a later answer selected or listed, and an answer asked
// on a stream since closed changes nothing. A frame or answer that can't be placed against the
// other (the stream's roster and a list's disagreeing, with no telling which is newer) holds its
// provider and is placed by one `accounts.list` asked at once.
// Where a provider has two or more logins, the sheet compares them and may switch: one switch at a
// time across providers and never beside 今すぐ更新, said done only once the host's own answer and
// what was read since name it (rpc-pod-chat-account-switch), and never while the stream is down nor
// while the provider is held (since the stream opened, until its first frame or a list asked since;
// after a frame PodChat couldn't take, until a roster read since is in force; or while a frame
// waits to be placed). A held list nothing reads again on its own (its read failed, or the
// stand-ins ran out) says so, so 今すぐ更新 can be pressed. Each list carries a revision that moves
// whenever what a question before a switch relies on changes.
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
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
import { createPodUsageRevisions } from './rpc-pod-chat-usage-revise'
import { createPodUsageRosters, type PodUsageSentMark } from './rpc-pod-chat-usage-roster'
import { createPodClaudeSystemSignIn } from './rpc-pod-chat-usage-signin'
import { createPodUsageStandIns } from './rpc-pod-chat-usage-standin'
import { subscribePodUsageFrames } from './rpc-pod-chat-usage-stream'
import { createPodUsageSwitching } from './rpc-pod-chat-usage-switching'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

export { podUsageFailureReason, podUsageRead } from './rpc-pod-chat-usage-read'
export { POD_USAGE_STALE_READ_GAP_MS } from './rpc-pod-chat-usage-switching'

export {
  POD_USAGE_REFRESH_COOLDOWN_MS,
  POD_USAGE_REFRESH_TIMEOUT_MS
} from './rpc-pod-chat-usage-refresh'
export {
  POD_USAGE_FALLBACK_GAP_MS,
  POD_USAGE_FALLBACK_LIMIT,
  POD_USAGE_PLACE_RETRY_MS
} from './rpc-pod-chat-usage-standin'
export { POD_USAGE_RECHECK_GAP_MS, POD_USAGE_RECHECK_LIMIT } from './rpc-pod-chat-usage-roster'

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
  const signIn = createPodClaudeSystemSignIn()
  const reader = createPodUsageListReader(client, () => ({
    at: merge.at(),
    rosters: rosters.ask(),
    stream: rosters.stream()
  }))
  /** The last answer taken (a stream frame or a list): when a roster moves on its own, its
   *  readings are read again under the rosters in force. */
  let lastWire: PodUsageWire | null = null
  let stopStream: (() => void) | null = null
  /** The stream is open and delivering: no error since it opened. A frame PodChat couldn't take
   *  doesn't stop it; it holds the rosters instead. */
  let streamUp = false

  const emit = (next: Partial<PodUsageState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) {
      listener(state)
    }
  }

  const context = (wire: PodUsageWire) => {
    const generation = client.getGeneration?.()
    return {
      keyFor: keys.issuer(generation),
      markFor: keys.markFor,
      claudeSystemSignedOut: signIn.observe(wire, generation),
      gemini: gemini.current()
    }
  }

  const project = (wire: PodUsageWire) => projectPodUsage(wire, context(wire))

  /** A held list nothing reads again on its own: no read of the adapter's own on its way or
   *  waiting its turn, no 今すぐ更新, sheet's read or switch (whose read back follows), and not just
   *  waiting for a stream that opened to say its rosters. */
  const checkFailed = (provider: PodUsageProviderId) => {
    const hold = rosters.holdOf(provider)
    return (
      hold !== null &&
      hold !== 'opening' &&
      !standIns.due() &&
      !refresh.running() &&
      !switching.reading() &&
      !switching.busy()
    )
  }

  const lists = createPodUsageRevisions({
    rosterMark: (provider) =>
      rosters.markOf(provider) + (provider === 'gemini' ? `\n${gemini.mark()}` : ''),
    held: (provider) => !rosters.trusted(provider),
    checkFailed
  })

  /** Set while new usage is being shown, which says every list's state itself. */
  let showing = false

  /** Shows the merged usage; a login no longer listed takes its key with it. A frame that waits
   *  to be placed is asked about first, so the list shows it being read. */
  const show = (providers: readonly PodUsageProvider[]) => {
    for (const id of POD_USAGE_PROVIDERS) {
      const shown = providers.find((provider) => provider.id === id)
      keys.retain(id, new Set(shown?.accounts?.list.map((account) => account.key)))
    }
    showing = true
    standIns.place()
    showing = false
    emit({ status: 'ready', usage: { providers: lists.revise(providers) }, live: streamUp })
  }

  /** What the sheet says of each held list again (a read started or ended, or none can start). */
  const readsMoved = () => {
    standIns.place()
    const providers = state.usage?.providers
    const next = showing || !providers ? null : lists.again(providers)
    if (next) {
      emit({ usage: { providers: next } })
    }
  }

  /** The rosters moved without new readings: the last readings, read again under them. */
  const reread = () => {
    if (lastWire) {
      show(merge.takeRoster(project(rosters.compose(lastWire))))
    }
  }

  // Gemini's saved logins arrive apart from the snapshots: what they say is shown over its roster.
  const gemini = createPodGeminiLogins(client, capabilities, {
    ask: rosters.ask,
    stream: rosters.stream,
    onList: (listed, asked, stream) => {
      if (rosters.takeGemini(listed, asked, stream)) {
        reread()
      }
    }
  })

  const takeStream = (wire: PodUsageWire) => {
    const taken = rosters.takeStream(wire)
    gemini.noteRoster(rosters.gemini())
    lastWire = wire
    streamUp = true
    show(merge.takeStream(project(taken.wire), taken.current))
  }

  /** A list's answer, unless it was asked on a stream since closed: whether it was taken.
   *  `forced` where it answers 今すぐ更新, which the person asked for. */
  const takeList = (answer: PodUsageListAnswer, forced = false): boolean => {
    if (answer.ticket.stream !== rosters.stream()) {
      return false
    }
    const taken = rosters.takeList(answer.wire, answer.ticket.rosters, forced)
    gemini.noteRoster(rosters.gemini())
    lastWire = answer.wire
    show(merge.takeList(project(taken.wire), answer.ticket, taken.current))
    return true
  }

  /** A Claude or ChatGPT switch's answer: where it didn't move the roster in force, it may still
   *  hold the provider (it takes back a login a frame put in force since lets one switch to), and
   *  the sheet says so. */
  const onSelected = (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => {
    if (rosters.takeSelected(provider, roster, sent)) {
      reread()
    } else {
      readsMoved()
    }
  }

  const onGeminiSelected = (selected: AntigravityAccountState, sent: PodUsageSentMark) => {
    if (rosters.takeGemini(selected, sent.at, sent.stream)) {
      gemini.replace(selected, client.getGeneration?.(), sent.at)
      reread()
    }
  }

  /** Every roster held from now on and every pending question withdrawn: a frame PodChat couldn't
   *  take, or a stream opening. */
  const distrust = () => {
    const providers = state.usage?.providers
    if (providers) {
      emit({ usage: { providers: lists.revise(providers, true) } })
    }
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
    epoch: rosters.stream,
    doubted: rosters.doubted,
    unread: rosters.unread,
    switching: () => switching.busy(),
    takeList,
    failedWithNothing,
    readsMoved
  })

  /** A frame PodChat couldn't take: held until a roster read since is in force, and one read in
   *  its place. */
  const refused = () => {
    rosters.invalidated()
    standIns.readInstead()
    distrust()
  }

  const openStream = () => {
    // A new stream: keys issued before name nothing, nothing is switched until its first frame
    // (or a list asked since) says every roster anew, and what was asked before changes nothing.
    rosters.streamOpened()
    const epoch = rosters.stream()
    streamUp = true
    standIns.opened()
    keys.restart()
    merge.streamOpened()
    distrust()
    stopStream = subscribePodUsageFrames(client, {
      onFrame: (wire) => {
        if (epoch === rosters.stream()) {
          standIns.goodFrame()
          takeStream(wire)
        }
      },
      onUnreadable: () => {
        if (epoch === rosters.stream()) {
          refused()
        }
      },
      onRefused: () => {
        if (epoch === rosters.stream()) {
          refused()
        }
      },
      onStreamError: () => {
        if (epoch === rosters.stream()) {
          // Not opened again here: the screen opens it the next time it comes back or reconnects.
          streamUp = false
          emit({ live: false })
          standIns.readInstead()
        }
      }
    })
  }

  const closeStream = () => {
    rosters.streamClosed()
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
    takeList: (answer) => takeList(answer, true),
    stream: rosters.stream,
    failedWithNothing,
    switching: () => switching.busy(),
    readsMoved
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
    claudeSignIn: signIn,
    mark: rosters.mark,
    unwatch: rosters.unwatch,
    stream: rosters.stream,
    held: (provider) =>
      provider
        ? !rosters.trusted(provider)
        : POD_USAGE_PROVIDERS.some((id) => {
            const hold = rosters.holdOf(id)
            return hold === 'invalid' || hold === 'doubt'
          }),
    verdict: rosters.verdict,
    recheck: () => standIns.place(true),
    readsMoved,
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
    switchUsageAccount: switching.switchUsageAccount
  }
}
