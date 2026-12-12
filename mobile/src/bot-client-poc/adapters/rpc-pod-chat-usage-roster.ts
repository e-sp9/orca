// Who is listed and who is in use, per provider, apart from the readings: each provider's roster
// (Claude's and ChatGPT's saved logins and System default, Gemini's saved Google logins, and each
// one's runtime target) follows the order things happened in on this phone, never a reading's time.
// One clock numbers everything: each `accounts.list` and Gemini list as it is asked, each stream
// frame as it arrives, each switch as it is sent, each frame PodChat couldn't take, each stream
// opened. Every list and switch is asked on one stream (it moves each time the stream opens or
// closes): an answer asked on another changes nothing.
// - A stream frame whose roster differs from the stream's last frame for any provider is a whole
//   snapshot (a usage update never changes a roster): every provider's roster is taken from it.
//   A frame repeating the stream's last roster may be a usage update or a whole snapshot going back
//   to it: where it differs from the roster in force, the provider is held from that frame on.
// - A list's answer (or a switch's) moves a provider's roster where it was asked after the roster
//   in force (each request has its own number, so two lists asked together never shut each other
//   out). Where a frame arrived after it was asked and says another roster, the two can't be put
//   in order: the provider is held from that frame on.
// - A provider is held until a roster asked or arrived after what holds it is in force: a frame
//   PodChat couldn't take or the stream opening (every provider), or a frame or answer that couldn't
//   be placed (that provider). A list asked before never lifts it, whatever it says. A hold that is
//   already there keeps its start while the same frame repeats; once a read lifted it with a roster
//   the stream still contradicts, that same disagreement holds again only after a pause, and only a
//   few times in a row.
// - Gemini's own list (and a switch's answer) say who agy is signed in to and who is selected; that
//   is shown over the roster in force while newer than it, never moves its order, never lifts a
//   hold, and never stands in for a roster naming more than one login in use.
// The readings of every answer still count, each login's by its own time (rpc-pod-chat-usage-merge),
// but only those of a login signed in as it is in the roster in force (rpc-pod-chat-usage-compose).
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import { POD_USAGE_PROVIDERS, type PodUsageProviderId } from '../core/pod-usage-model'
import {
  podComposeUsage,
  podLoginIdentity,
  podRosterPartsOf,
  type PodUsageGeminiParts,
  type PodUsageRosterParts
} from './rpc-pod-chat-usage-compose'
import { createPodUsageSwitchWatch } from './rpc-pod-chat-usage-watch'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** A switch as it was sent: when, and on which stream. */
export type PodUsageSentMark = { at: number; stream: number }

/** After a read lifted a hold with a roster the stream still contradicts, the same disagreement
 *  holds the provider again only this long after, and only this many times in a row. */
export const POD_USAGE_RECHECK_GAP_MS = 60_000
export const POD_USAGE_RECHECK_LIMIT = 3

/** Why a provider can't be switched now: the stream just opened and hasn't said its roster yet, a
 *  frame PodChat couldn't take, or a frame or answer that couldn't be placed in order. */
export type PodUsageRosterHold = 'opening' | 'invalid' | 'doubt' | null

/** A provider's roster as text, for telling a change; Gemini's without its logins' readings. */
function keyOf(parts: PodUsageRosterParts, id: PodUsageProviderId): string {
  if (id !== 'gemini') {
    return JSON.stringify(parts[id])
  }
  const { accounts, target } = parts.gemini
  return JSON.stringify([
    target,
    accounts.kind === 'ok'
      ? accounts.value.map((entry) => [entry.accountId, entry.active, entry.selected, entry.email])
      : accounts.kind
  ])
}

export type PodUsageRosterTake = {
  /** The snapshot as it is to be read: its readings, every provider's roster in force. */
  wire: PodUsageWire
  /** Each provider whose roster in this snapshot is the one in force (it moved it, or matches it). */
  current: ReadonlySet<PodUsageProviderId>
}

type PerProvider<T> = Record<PodUsageProviderId, T>
type Settled = { stream: string; roster: string; at: number; count: number }

const perProvider = <T>(value: T): PerProvider<T> => ({
  claude: value,
  chatgpt: value,
  gemini: value
})

export function createPodUsageRosters() {
  let clock = 0
  /** The rosters in force, from the stream and the lists (and Claude's and ChatGPT's switches). */
  let base: PodUsageRosterParts | null = null
  /** When each provider's roster in force was asked (a list, a switch) or arrived (a frame). */
  const accepted = perProvider(0)
  /** A roster asked or arrived after this is needed: the last frame PodChat couldn't take, or the
   *  stream opening, whichever came last. */
  let barrier = 0
  let barrierKind: 'opening' | 'invalid' = 'opening'
  /** When a frame or answer that couldn't be placed arrived; null when none holds the provider. */
  const doubt = perProvider<number | null>(null)
  /** The disagreement a read last lifted: the stream's roster, the one in force, when, how often. */
  const settled = perProvider<Settled | null>(null)
  /** Moves each time the stream opens or closes. */
  let stream = 0
  /** The stream's own last frame: when it arrived and its roster per provider. Null until its
   *  first whole frame; each roster null after a frame PodChat couldn't read (at `unreadAt`). */
  let last: { at: number; keys: PerProvider<string | null> } | null = null
  let unreadAt = 0
  /** Gemini's own list or a switch's answer: who agy is signed in to and who is selected. */
  let google: { state: AntigravityAccountState; at: number } | null = null

  /** The rosters as shown: Gemini's own list over the roster in force while newer than it, unless
   *  that roster names more than one login in use. */
  const view = (): PodUsageRosterParts | null => {
    const accounts = base?.gemini.accounts
    if (
      !base ||
      !google ||
      google.at <= accepted.gemini ||
      accounts?.kind !== 'ok' ||
      accounts.value.filter((entry) => entry.active).length > 1
    ) {
      return base
    }
    const { activeAccountId, selectedAccountId } = google.state
    // Selected only where the snapshot says who is (an older host leaves it out).
    const value = accounts.value.map((entry) => ({
      ...entry,
      active: entry.accountId === activeAccountId,
      selected: entry.selected === undefined ? undefined : entry.accountId === selectedAccountId
    }))
    return { ...base, gemini: { ...base.gemini, accounts: { kind: 'ok', value } } }
  }

  const inUse = (id: PodUsageProviderId): string | null | undefined => {
    const shown = view()
    if (!shown) {
      return undefined
    }
    if (id === 'gemini') {
      const accounts = shown.gemini.accounts
      const actives = accounts.kind === 'ok' ? accounts.value.filter((entry) => entry.active) : []
      return actives.length === 1 ? actives[0].accountId : undefined
    }
    const roster = shown[id].roster
    if (roster.kind !== 'ok') {
      return undefined
    }
    const { activeAccountIdsByRuntime, activeAccountId } = roster.value
    return activeAccountIdsByRuntime ? activeAccountIdsByRuntime.host : activeAccountId
  }

  /** Gemini's login selected for new launches, by the rosters as shown (or its own list where the
   *  snapshot says nobody); undefined where neither tells. */
  const selected = (): string | null | undefined => {
    const accounts = view()?.gemini.accounts
    const entries = accounts?.kind === 'ok' ? accounts.value : []
    if (entries.some((entry) => entry.selected !== undefined)) {
      return entries.find((entry) => entry.selected)?.accountId ?? null
    }
    return google?.state.selectedAccountId
  }

  const watch = createPodUsageSwitchWatch({
    inUse,
    selected,
    restores: () => google?.state.restoresSelectionAtLaunch === true,
    identity: (id, accountId) => {
      const shown = view()
      return shown ? podLoginIdentity(shown, id, accountId, google?.state ?? null) : null
    }
  })

  /** The roster in force for a provider and the stream's own last one differ, from `since`: hold
   *  it, unless a hold already waits on this disagreement or a read just lifted the same one. */
  const disagree = (id: PodUsageProviderId, since: number, streamKey: string) => {
    if (doubt[id] !== null || !base) {
      return
    }
    const lifted = settled[id]
    if (
      lifted &&
      lifted.stream === streamKey &&
      lifted.roster === keyOf(base, id) &&
      (Date.now() - lifted.at < POD_USAGE_RECHECK_GAP_MS || lifted.count >= POD_USAGE_RECHECK_LIMIT)
    ) {
      return
    }
    doubt[id] = since
  }

  /** Puts `roster` in force for a provider, as asked or arrived at `at`. */
  const adopt = (
    id: PodUsageProviderId,
    roster: PodUsageRosterParts[PodUsageProviderId],
    at: number
  ) => {
    base = base ? { ...base, [id]: roster } : null
    accepted[id] = at
    const held = doubt[id]
    if (held !== null && at > held && base) {
      doubt[id] = null
      const streamKey = last?.keys[id]
      const rosterKey = keyOf(base, id)
      const before = settled[id]
      settled[id] =
        streamKey != null && streamKey !== rosterKey
          ? {
              stream: streamKey,
              roster: rosterKey,
              at: Date.now(),
              count:
                before?.stream === streamKey && before.roster === rosterKey ? before.count + 1 : 1
            }
          : null
    }
  }

  /** A roster known as of `at` (a list's or a switch's answer): where a frame arrived since and
   *  says another, the provider is held from that frame on. */
  const placeAgainstStream = (id: PodUsageProviderId, at: number) => {
    const streamKey = last?.keys[id]
    if (last && base && last.at > at && streamKey != null && streamKey !== keyOf(base, id)) {
      disagree(id, last.at, streamKey)
    }
  }

  const taken = (wire: PodUsageWire): PodUsageRosterTake => {
    const incoming = podRosterPartsOf(wire)
    const shown = view() ?? incoming
    watch.observe()
    return {
      wire: podComposeUsage(wire, shown),
      current: new Set(POD_USAGE_PROVIDERS.filter((id) => keyOf(incoming, id) === keyOf(shown, id)))
    }
  }

  const holdOf = (id: PodUsageProviderId): PodUsageRosterHold =>
    doubt[id] !== null ? 'doubt' : accepted[id] <= barrier ? barrierKind : null

  return {
    /** A list or Gemini list being asked: its own number. */
    ask: (): number => (clock += 1),
    /** A switch being sent to `target` (from `before`): its number and stream, and from now on
     *  what the rosters say of that provider is watched until `unwatch`. */
    mark(
      id: PodUsageProviderId,
      target: string | null,
      before: string | null | undefined
    ): PodUsageSentMark {
      watch.start(id, target, before)
      return { at: (clock += 1), stream }
    },
    /** What the rosters said of the switch since it was sent (rpc-pod-chat-usage-watch). */
    verdict: watch.verdict,
    unwatch: watch.stop,
    /** A stream frame. */
    takeStream(wire: PodUsageWire): PodUsageRosterTake {
      const at = (clock += 1)
      const incoming = podRosterPartsOf(wire)
      const keys: PerProvider<string> = {
        claude: keyOf(incoming, 'claude'),
        chatgpt: keyOf(incoming, 'chatgpt'),
        gemini: keyOf(incoming, 'gemini')
      }
      const previous = last
      const whole =
        previous === null ||
        POD_USAGE_PROVIDERS.some(
          (id) => previous.keys[id] != null && previous.keys[id] !== keys[id]
        )
      if (!base) {
        base = incoming
      }
      for (const id of POD_USAGE_PROVIDERS) {
        // After a frame PodChat couldn't read: newer than anything in force from before it.
        if (whole || (previous?.keys[id] == null && accepted[id] < unreadAt)) {
          adopt(id, incoming[id], at)
        } else if (keys[id] !== keyOf(base, id)) {
          disagree(id, at, keys[id])
        }
      }
      last = { at, keys }
      return taken(wire)
    },
    /** A list's answer, asked at `asked`. */
    takeList(wire: PodUsageWire, asked: number): PodUsageRosterTake {
      const incoming = podRosterPartsOf(wire)
      if (!base) {
        base = incoming
      }
      for (const id of POD_USAGE_PROVIDERS) {
        if (asked > accepted[id]) {
          adopt(id, incoming[id], asked)
          placeAgainstStream(id, asked)
        }
      }
      return taken(wire)
    },
    /** A Claude or ChatGPT switch's answer: the host's roster right after it, taken where nothing
     *  moved that provider since it was sent on this stream. */
    takeSelected(id: 'claude' | 'chatgpt', roster: PodUsageRoster, sent: PodUsageSentMark) {
      if (!base || sent.stream !== stream || sent.at <= accepted[id]) {
        return false
      }
      adopt(id, { ...base[id], roster: { kind: 'ok', value: roster } }, sent.at)
      placeAgainstStream(id, sent.at)
      watch.observe()
      return true
    },
    /** Who agy is signed in to now and who is selected, by Gemini's own list (asked at `at`) or a
     *  switch's answer (sent at `at` on the stream `sentOn`): shown while newer than the roster in
     *  force, never lifting a hold. */
    takeGemini(state: AntigravityAccountState, at: number, sentOn: number): boolean {
      if (sentOn !== stream || (google !== null && at <= google.at)) {
        return false
      }
      google = { state, at }
      watch.observe()
      return true
    },
    /** A frame PodChat couldn't take: `refused` by the official decoder (which starts over, so its
     *  next frame is whole), or `unreadable` by PodChat (the decoder keeps its own). */
    invalidated(kind: 'refused' | 'unreadable') {
      barrier = clock += 1
      barrierKind = 'invalid'
      if (kind === 'refused') {
        last = null
      } else {
        last = { at: barrier, keys: perProvider<string | null>(null) }
        unreadAt = barrier
      }
    },
    /** Why this provider can't be switched now; null when nothing holds it. */
    holdOf,
    /** This provider's roster can be switched: read since the stream opened and since the last
     *  frame PodChat couldn't take, and nothing waits to be placed. */
    trusted: (id: PodUsageProviderId): boolean => holdOf(id) === null,
    /** A frame or answer waits for a list to be placed. */
    doubted: (): boolean => POD_USAGE_PROVIDERS.some((id) => doubt[id] !== null),
    /** A provider needs a roster read after the last frame PodChat couldn't take. */
    unread: (): boolean =>
      barrierKind === 'invalid' && POD_USAGE_PROVIDERS.some((id) => accepted[id] <= barrier),
    /** The login the host's own slot uses by the rosters as shown (null: System default);
     *  undefined where they can't tell. */
    inUse,
    /** A provider's roster as shown, as text: any change to it (a login listed or gone, renamed,
     *  in use, selected, signed in or out) moves it. */
    markOf(id: PodUsageProviderId): string {
      const shown = view()
      return shown ? keyOf(shown, id) : ''
    },
    /** Gemini's roster in force (its own list aside): what its own list is compared with. */
    gemini: (): PodUsageGeminiParts | null => base?.gemini ?? null,
    /** The readings of `wire` under the rosters as shown now. */
    compose(wire: PodUsageWire): PodUsageWire {
      const shown = view()
      return shown ? podComposeUsage(wire, shown) : wire
    },
    /** A stream opened: nothing is switched until its first frame (or a list asked since) says
     *  every roster anew. */
    streamOpened() {
      stream += 1
      last = null
      google = null
      barrier = clock += 1
      barrierKind = 'opening'
    },
    /** The stream closed: what was asked on it changes nothing any more. */
    streamClosed() {
      stream += 1
    },
    /** The stream there is now. */
    stream: () => stream
  }
}

export type PodUsageRosters = ReturnType<typeof createPodUsageRosters>
