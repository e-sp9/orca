// Who is listed and who is in use, per provider, apart from the readings: each provider's roster
// (Claude's and ChatGPT's saved logins and System default, Gemini's saved Google logins, and each
// one's runtime target) follows the order things happened in on this phone, never a reading's time.
// One clock numbers everything: each `accounts.list` and Gemini list as it is asked, each stream
// frame as it arrives, each switch as it is sent, each frame PodChat couldn't take, each stream
// opened. Every list and switch is asked on one stream (it moves each time the stream opens or
// closes): an answer asked on another changes nothing.
// - Each provider is told apart: a frame says a provider's roster anew only where it differs from
//   what the stream last said of that provider, and only that provider's roster is taken from it.
//   Where the roster in force is an answer (a list's or a switch's) taking back a login the stream
//   last let one switch to, and one the frame lets one switch to, the two can't be put in order (the
//   host may have read the frame before that answer, waiting on the readings before sending it):
//   the answer stays in force, and the provider is held from that frame on, as an answer taking a
//   login back holds it (below).
//   A frame repeating the stream's last roster of a provider may be a usage update, or a snapshot
//   the host sends for one on a link that doesn't take usage updates (its last roster, however old),
//   or a whole snapshot that changed another provider alone (the host may have read this one before
//   it waited on the readings): PodChat can't tell it from a whole snapshot going back to that
//   roster, so it never puts that roster in force, and another provider's change neither lifts this
//   one's hold nor outdates a list asked for it. Where it differs from the roster in force, the
//   provider is held from that frame on; where it takes back a login the roster in force lets one
//   switch to (gone, signed out, needing a sign-in, someone else signed in), held whatever a read
//   settled before (rpc-pod-chat-usage-doubt).
// - A frame PodChat couldn't take (refused by the official decoder, or unreadable) leaves what the
//   stream last said of each provider as it was. The first frame after it may repeat the stream's
//   last roster however old, or one older than a list read meanwhile: where it matches a provider's
//   roster in force, it lifts the hold that frame left on that provider, and no other, without
//   moving the roster's order (a list asked before it, such as the one read in its place, still
//   counts), and it holds each other one at once until a list asked after it is in force. On a
//   stream whose first frame was such a one, it is shown where nothing is in force, held all the
//   same.
// - A list's answer (or a switch's) moves a provider's roster where it was asked after the roster
//   in force (each request has its own number, so two lists asked together never shut each other
//   out). Where a frame arrived after it was asked and says another roster, the two can't be put
//   in order: the provider is held from that frame on, whatever was settled before. So too where
//   it was asked before the frame that put the roster in force, and takes back a login that frame
//   lets one switch to, though it isn't put in force.
// - An answer taking back a login a frame lets one switch to, the two not put in order (either
//   way above), holds the provider until an answer asked after that frame is in force. No frame
//   lifts it, whatever it says: one repeating that roster, one moving it again, or one taking the
//   login back itself.
// - A provider is held until a roster asked or arrived after what holds it is in force: a frame
//   PodChat couldn't take or the stream opening (every provider), or a frame or answer that couldn't
//   be placed (that provider; rpc-pod-chat-usage-doubt, which also notes what a read settled and
//   how often). A list asked before never lifts it, whatever it says. Once reads found the same
//   disagreement often enough, a list lifts it only where it answers 今すぐ更新 and the stream's
//   roster takes back no login the list lets one switch to. The stream opening again forgets what
//   an answer took back on the one before.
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
  podRosterWithdraws,
  type PodUsageGeminiParts,
  type PodUsageRosterParts
} from './rpc-pod-chat-usage-compose'
import { createPodUsageDoubts } from './rpc-pod-chat-usage-doubt'
import { createPodUsageSwitchWatch } from './rpc-pod-chat-usage-watch'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** A switch as it was sent: when, and on which stream. */
export type PodUsageSentMark = { at: number; stream: number }

export { POD_USAGE_RECHECK_GAP_MS, POD_USAGE_RECHECK_LIMIT } from './rpc-pod-chat-usage-doubt'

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
  /** Each provider's roster in force is an answer's (a list's or a switch's), not a frame's. */
  const answered = perProvider(false)
  /** When the first frame after one PodChat couldn't take matched each provider's roster in force:
   *  that lifts the hold that frame left as a roster read since would, the roster's order left as
   *  it was. */
  const matched = perProvider(0)
  /** From when an answer (a list's or a switch's) took back a login a frame lets one switch to, the
   *  two not put in order: an answer asked after this is needed, no frame being enough. 0 when no
   *  such answer holds the provider. */
  const takenBack = perProvider(0)
  /** A roster asked or arrived after this is needed: the last frame PodChat couldn't take, or the
   *  stream opening, whichever came last. */
  let barrier = 0
  let barrierKind: 'opening' | 'invalid' = 'opening'
  /** Moves each time the stream opens or closes. */
  let stream = 0
  /** The stream's own last frame read: when it arrived, its roster per provider as text, and its
   *  rosters. Null until its first frame; kept through a frame PodChat couldn't take. */
  let last: { at: number; keys: PerProvider<string>; parts: PodUsageRosterParts } | null = null
  /** A frame PodChat couldn't take arrived on this stream since its last frame read (or since it
   *  opened): the next one is never put in force on its own. */
  let missed = false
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
    // Selected only where the snapshot says who is: the host marks the selected login alone and
    // leaves the others out, an older host leaves out every one.
    const saysSelected = accounts.value.some((entry) => entry.selected !== undefined)
    const value = accounts.value.map((entry) => ({
      ...entry,
      active: entry.accountId === activeAccountId,
      selected: saysSelected ? entry.accountId === selectedAccountId : undefined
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

  /** An answer asked at `asked` (a list, a switch's, Gemini's own list), taken or not: what it says
   *  of who is signed in to the login switched to, for the switch being watched. */
  const vouch = (
    asked: number,
    parts: PodUsageRosterParts,
    listed: AntigravityAccountState | null
  ) => {
    watch.answered(asked, (id, accountId) => podLoginIdentity(parts, id, accountId, listed))
  }

  /** Frames and answers that couldn't be placed, and what reads settled of them. */
  const doubts = createPodUsageDoubts({
    stream: (id) => last?.keys[id],
    inForce: (id) => (base ? keyOf(base, id) : null)
  })

  /** A frame's (or a list's) rosters take back a login the roster in force lets one switch to. */
  const withdrawn = (id: PodUsageProviderId, frame: PodUsageRosterParts | null | undefined) =>
    base !== null && frame != null && podRosterWithdraws(base, frame, id)

  /** The roster in force takes back a login a frame's rosters let one switch to. */
  const restored = (id: PodUsageProviderId, frame: PodUsageRosterParts | null | undefined) =>
    base !== null && frame != null && podRosterWithdraws(frame, base, id)

  /** Puts `roster` in force for a provider, as asked (an `answer`) or arrived at `at`: true where
   *  that settled a hold (rpc-pod-chat-usage-doubt). An answer to 今すぐ更新 (`forced`) settles one
   *  that reads found often enough too, unless the stream's roster takes back a login it lets one
   *  switch to. A hold an answer taking a login back left is lifted only by an answer asked after
   *  it (`takenBack`). */
  const adopt = (
    id: PodUsageProviderId,
    roster: PodUsageRosterParts[PodUsageProviderId],
    at: number,
    answer: boolean,
    forced = false
  ): boolean => {
    base = base ? { ...base, [id]: roster } : null
    accepted[id] = at
    answered[id] = answer
    takenBack[id] = answer && at > takenBack[id] ? 0 : takenBack[id]
    return doubts.settle(id, at, forced && !withdrawn(id, last?.parts))
  }

  /** A roster known as of `at` (a list's or a switch's answer) put in force: where a frame arrived
   *  since and says another, the provider is held from that frame on, whatever an earlier read
   *  settled. A read that settled a hold with this answer (asked after the hold's frame, and
   *  counted) stands for the same frame repeated meanwhile, unless that frame takes back a login
   *  this answer lets one switch to. */
  const placeAgainstStream = (id: PodUsageProviderId, at: number, settledHold: boolean) => {
    const streamKey = last?.keys[id]
    if (
      (!settledHold || withdrawn(id, last?.parts)) &&
      last &&
      base &&
      last.at > at &&
      streamKey != null &&
      streamKey !== keyOf(base, id)
    ) {
      doubts.disagree(id, last.at, streamKey, true)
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

  /** A roster was put in force, or matched, since the stream opened or the last frame PodChat
   *  couldn't take. */
  const readSince = (id: PodUsageProviderId) => Math.max(accepted[id], matched[id]) > barrier

  const holdOf = (id: PodUsageProviderId): PodUsageRosterHold =>
    doubts.held(id) || takenBack[id] > 0 ? 'doubt' : readSince(id) ? null : barrierKind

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
      const at = (clock += 1)
      watch.start(id, target, before, at)
      return { at, stream }
    },
    /** What the rosters said of the switch since it was sent (rpc-pod-chat-usage-watch). */
    verdict: watch.verdict,
    unwatch: watch.stop,
    /** A stream frame, a whole snapshot or a usage update alike. */
    takeStream(wire: PodUsageWire): PodUsageRosterTake {
      const at = (clock += 1)
      const incoming = podRosterPartsOf(wire)
      const keys: PerProvider<string> = {
        claude: keyOf(incoming, 'claude'),
        chatgpt: keyOf(incoming, 'chatgpt'),
        gemini: keyOf(incoming, 'gemini')
      }
      const previous = last
      const afterMissed = missed
      last = { at, keys, parts: incoming }
      missed = false
      const inForce = base
      if (!base) {
        base = incoming
      }
      for (const id of POD_USAGE_PROVIDERS) {
        if (afterMissed) {
          // After a frame PodChat couldn't take: lifts the hold that frame left only where it
          // matches what is, leaving a list asked before it (the one read in its place) to count.
          // A hold a frame or answer that couldn't be placed left stays until a roster is in force.
          if (inForce && keys[id] === keyOf(inForce, id)) {
            matched[id] = at
          } else if (inForce) {
            doubts.disagree(id, at, keys[id], true)
          }
        } else if (previous === null || previous.keys[id] !== keys[id]) {
          // An answer in force that took back a login the stream offered, and takes back one this
          // frame offers, may be the newer word: held from this frame on, until an answer.
          if (answered[id] && restored(id, previous?.parts) && restored(id, incoming)) {
            doubts.disagree(id, (takenBack[id] = at), keys[id], true)
          } else {
            adopt(id, incoming[id], at, false)
          }
        } else if (keys[id] !== keyOf(base, id)) {
          doubts.disagree(id, at, keys[id], withdrawn(id, incoming))
        }
      }
      doubts.review()
      return taken(wire)
    },
    /** A list's answer, asked at `asked`; `forced` where it answers 今すぐ更新. */
    takeList(wire: PodUsageWire, asked: number, forced = false): PodUsageRosterTake {
      const incoming = podRosterPartsOf(wire)
      if (!base) {
        base = incoming
      }
      vouch(asked, incoming, google?.state ?? null)
      for (const id of POD_USAGE_PROVIDERS) {
        if (asked > accepted[id]) {
          placeAgainstStream(id, asked, adopt(id, incoming[id], asked, true, forced))
        } else if (!answered[id] && withdrawn(id, incoming)) {
          // Asked before the frame in force, and takes back a login it offers: held from it on,
          // until an answer asked after it.
          doubts.disagree(id, (takenBack[id] = accepted[id]), keyOf(incoming, id), true)
        }
      }
      doubts.review()
      return taken(wire)
    },
    /** A Claude or ChatGPT switch's answer: the host's roster right after it, taken where nothing
     *  moved that provider since it was sent on this stream (who it says is signed in to the login
     *  switched to counts either way). */
    takeSelected(id: 'claude' | 'chatgpt', roster: PodUsageRoster, sent: PodUsageSentMark) {
      if (!base || sent.stream !== stream) {
        return false
      }
      vouch(
        sent.at,
        { ...base, [id]: { ...base[id], roster: { kind: 'ok', value: roster } } },
        null
      )
      if (sent.at <= accepted[id]) {
        return false
      }
      placeAgainstStream(
        id,
        sent.at,
        adopt(id, { ...base[id], roster: { kind: 'ok', value: roster } }, sent.at, true)
      )
      doubts.review()
      watch.observe()
      return true
    },
    /** Who agy is signed in to now and who is selected, by Gemini's own list (asked at `at`) or a
     *  switch's answer (sent at `at` on the stream `sentOn`): shown while newer than the roster in
     *  force, never lifting a hold (who it says is signed in to the login switched to counts
     *  either way). */
    takeGemini(state: AntigravityAccountState, at: number, sentOn: number): boolean {
      if (sentOn !== stream) {
        return false
      }
      if (base) {
        vouch(at, base, state)
      }
      if (google !== null && at <= google.at) {
        return false
      }
      google = { state, at }
      watch.observe()
      return true
    },
    /** A frame PodChat couldn't take, refused by the official decoder or unreadable by PodChat:
     *  what the stream last said of each provider stays what the next frame is compared with. */
    invalidated() {
      barrier = clock += 1
      barrierKind = 'invalid'
      missed = true
      doubts.review()
    },
    /** Why this provider can't be switched now; null when nothing holds it. */
    holdOf,
    /** This provider's roster can be switched: read since the stream opened and since the last
     *  frame PodChat couldn't take, and nothing waits to be placed. */
    trusted: (id: PodUsageProviderId): boolean => holdOf(id) === null,
    /** A frame or answer waits for a list to be placed, one a read is still asked for on its own. */
    doubted: () => doubts.wanted() || POD_USAGE_PROVIDERS.some((id) => takenBack[id] > 0),
    /** A provider needs a roster read after the last frame PodChat couldn't take. */
    unread: (): boolean =>
      barrierKind === 'invalid' && POD_USAGE_PROVIDERS.some((id) => !readSince(id)),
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
      missed = false
      google = null
      Object.assign(takenBack, perProvider(0))
      barrier = clock += 1
      barrierKind = 'opening'
      doubts.review()
    },
    /** The stream closed: what was asked on it changes nothing any more, and nothing settled on it
     *  counts. */
    streamClosed() {
      stream += 1
      last = null
      missed = false
      doubts.review()
    },
    /** The stream there is now. */
    stream: () => stream
  }
}

export type PodUsageRosters = ReturnType<typeof createPodUsageRosters>
