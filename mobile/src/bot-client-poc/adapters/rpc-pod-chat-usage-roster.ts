// Who is listed and who is in use, per provider, apart from the readings: each provider's roster
// (Claude's and ChatGPT's saved logins and System default, Gemini's saved Google logins, and each
// one's runtime target) follows the order things happened in on this phone, never a reading's time.
// One clock numbers everything: each `accounts.list` and Gemini list as it is asked, each stream
// frame as it arrives, each switch as it is sent, each frame PodChat couldn't take.
// - A stream frame moves a provider's roster where the stream's own roster changed since its last
//   frame: only a whole snapshot changes it (a usage update repeats the last one's roster). A frame
//   repeating it where a later list or switch shows another can't be placed (an update of the old
//   roster, or a whole snapshot going back to it): the provider is held until a list asked after
//   that frame says which, and the adapter asks for one at once.
// - A list's answer moves a provider's roster where it was asked after the roster in force (each
//   request has its own number, so two lists asked together never shut each other out), and is
//   never taken over one asked or arrived later.
// - A switch's answer moves the provider's roster where nothing moved it since the switch was sent
//   on the same stream; Gemini's list read on its own moves who is in use and selected there.
// - A provider can be switched only once a roster read after the last frame PodChat couldn't take
//   is in force (a list asked before that frame never restores it), and while nothing holds it.
// The readings of every answer still count, each login's by its own time (rpc-pod-chat-usage-merge),
// but only those of a login signed in as it is in the roster in force (rpc-pod-chat-usage-compose).
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import { POD_USAGE_PROVIDERS, type PodUsageProviderId } from '../core/pod-usage-model'
import {
  podComposeUsage,
  podRosterPartsOf,
  type PodUsageRosterParts
} from './rpc-pod-chat-usage-compose'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** A switch as it was sent: when, and on which stream. */
export type PodUsageSentMark = { at: number; stream: number }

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

export function createPodUsageRosters() {
  let clock = 0
  let shown: PodUsageRosterParts | null = null
  /** When the roster in force was asked (a list, a Gemini list, a switch) or arrived (a frame). */
  const accepted: PerProvider<number> = { claude: 0, chatgpt: 0, gemini: 0 }
  /** When the last frame PodChat couldn't take arrived. */
  const invalid: PerProvider<number> = { claude: 0, chatgpt: 0, gemini: 0 }
  /** When a frame that couldn't be placed arrived; null when none waits for a list. */
  const doubt: PerProvider<number | null> = { claude: null, chatgpt: null, gemini: null }
  /** Moves each time the stream opens again. */
  let stream = 0
  /** The stream's own last roster per provider: null (the record) until its first whole frame;
   *  null (a key) after a frame PodChat couldn't read, which arrived at `unreadAt`. */
  let streamKeys: PerProvider<string | null> | null = null
  let unreadAt = 0

  /** A provider whose roster now matches the stream's own needs no list to place a frame. */
  const settle = () => {
    for (const id of POD_USAGE_PROVIDERS) {
      const own = streamKeys?.[id]
      if (doubt[id] !== null && shown && own != null && own === keyOf(shown, id)) {
        doubt[id] = null
      }
    }
  }

  /** Takes the provider's roster from `incoming` where `moves` says so, at `at`. */
  const take = (
    wire: PodUsageWire,
    at: number,
    moves: (id: PodUsageProviderId, inForce: PodUsageRosterParts) => boolean
  ): PodUsageRosterTake => {
    const incoming = podRosterPartsOf(wire)
    const next: PodUsageRosterParts = shown ? { ...shown } : incoming
    for (const id of POD_USAGE_PROVIDERS) {
      if (!shown || moves(id, next)) {
        Object.assign(next, { [id]: incoming[id] })
        accepted[id] = at
        if ((doubt[id] ?? Infinity) < at) {
          doubt[id] = null
        }
      }
    }
    shown = next
    settle()
    const current = new Set(
      POD_USAGE_PROVIDERS.filter((id) => keyOf(incoming, id) === keyOf(next, id))
    )
    return { wire: podComposeUsage(wire, next), current }
  }

  return {
    /** A list or Gemini list being asked: its own number. */
    ask: (): number => (clock += 1),
    /** A switch being sent. */
    mark: (): PodUsageSentMark => ({ at: (clock += 1), stream }),
    /** A stream frame. */
    takeStream(wire: PodUsageWire): PodUsageRosterTake {
      const at = (clock += 1)
      const last = streamKeys
      const incoming = podRosterPartsOf(wire)
      const keys: PerProvider<string | null> = {
        claude: keyOf(incoming, 'claude'),
        chatgpt: keyOf(incoming, 'chatgpt'),
        gemini: keyOf(incoming, 'gemini')
      }
      const taken = take(wire, at, (id, next) => {
        const previous = last?.[id]
        const moved =
          last === null ||
          (previous != null && previous !== keys[id]) ||
          // After a frame PodChat couldn't read: newer than anything shown from before it.
          (previous == null && accepted[id] < unreadAt)
        if (!moved && keys[id] !== keyOf(next, id)) {
          doubt[id] = at
        }
        return moved
      })
      streamKeys = keys
      settle()
      return taken
    },
    /** A list's answer, asked at `asked`. */
    takeList(wire: PodUsageWire, asked: number): PodUsageRosterTake {
      return take(wire, asked, (id) => asked > accepted[id])
    },
    /** A Claude or ChatGPT switch's answer: the host's roster right after it. */
    takeSelected(id: 'claude' | 'chatgpt', roster: PodUsageRoster, sent: PodUsageSentMark) {
      if (!shown || sent.stream !== stream || sent.at <= accepted[id]) {
        return false
      }
      shown = { ...shown, [id]: { ...shown[id], roster: { kind: 'ok', value: roster } } }
      accepted[id] = sent.at
      if ((doubt[id] ?? Infinity) < sent.at) {
        doubt[id] = null
      }
      settle()
      return true
    },
    /** Who agy is signed in to now and who is selected, by Gemini's own list (asked at `asked`) or
     *  a switch's answer (sent as `sent`). */
    takeGemini(state: AntigravityAccountState, at: number, sentOn?: number): boolean {
      const accounts = shown?.gemini.accounts
      if (
        !shown ||
        accounts?.kind !== 'ok' ||
        (sentOn !== undefined && sentOn !== stream) ||
        at <= accepted.gemini
      ) {
        return false
      }
      // Selected only where the snapshot says who is (an older host leaves it out).
      const value = accounts.value.map((entry) => ({
        ...entry,
        active: entry.accountId === state.activeAccountId,
        selected:
          entry.selected === undefined ? undefined : entry.accountId === state.selectedAccountId
      }))
      shown = { ...shown, gemini: { ...shown.gemini, accounts: { kind: 'ok', value } } }
      accepted.gemini = at
      if ((doubt.gemini ?? Infinity) < at) {
        doubt.gemini = null
      }
      settle()
      return true
    },
    /** A frame PodChat couldn't take: `refused` by the official decoder (which starts over, so its
     *  next frame is whole), or `unreadable` by PodChat (the decoder keeps its own). */
    invalidated(kind: 'refused' | 'unreadable') {
      const at = (clock += 1)
      for (const id of POD_USAGE_PROVIDERS) {
        invalid[id] = at
      }
      if (kind === 'refused') {
        streamKeys = null
      } else {
        streamKeys = { claude: null, chatgpt: null, gemini: null }
        unreadAt = at
      }
    },
    /** This provider's roster can be switched: read since the last frame PodChat couldn't take,
     *  and no frame waits to be placed. */
    trusted: (id: PodUsageProviderId): boolean => accepted[id] > invalid[id] && doubt[id] === null,
    /** The latest frame that waits for a list to be placed; null when none. */
    doubted(): number | null {
      const waiting = POD_USAGE_PROVIDERS.flatMap((id) => (doubt[id] === null ? [] : [doubt[id]]))
      return waiting.length > 0 ? Math.max(...waiting) : null
    },
    /** The login the host's own slot uses by the roster in force (null: System default); undefined
     *  where the roster can't tell. */
    inUse(id: PodUsageProviderId): string | null | undefined {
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
    },
    /** A provider's roster in force as text: any change to it (a login listed or gone, renamed,
     *  in use, selected, signed in or out) moves it. */
    markOf(id: PodUsageProviderId): string {
      return shown ? keyOf(shown, id) : ''
    },
    /** The readings of `wire` under the rosters in force now. */
    compose(wire: PodUsageWire): PodUsageWire {
      return shown ? podComposeUsage(wire, shown) : wire
    },
    /** A stream opened again: its first frame is whole and moves every roster. */
    streamOpened() {
      stream += 1
      streamKeys = null
    },
    /** The stream there is now. */
    stream: () => stream
  }
}

export type PodUsageRosters = ReturnType<typeof createPodUsageRosters>
