// Who is listed and who is in use, per provider, apart from the readings: each provider's roster
// (Claude's and ChatGPT's saved logins and System default, Gemini's saved Google logins, and each
// one's runtime target) follows the order things happened in on this phone, never a reading's time.
// - A stream frame moves a provider's roster where the stream's own roster changed since its last
//   frame (a frame repeating an earlier roster, as a usage update does, moves nothing). Every
//   frame also orders after each list asked before it.
// - An `accounts.list` answer moves a provider's roster only where nothing did since it was asked
//   (no stream frame, no switch's answer, no other list): a late answer never brings back a login
//   removed, renamed or signed out meanwhile.
// - A switch's answer is the host's roster right after it: it moves the provider's at once.
// The readings of every answer still count, each login's by its own time (rpc-pod-chat-usage-merge).
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import { POD_USAGE_PROVIDERS, type PodUsageProviderId } from '../core/pod-usage-model'
import type {
  PodUsageAntigravityRoster,
  PodUsageRoster,
  PodUsageTarget,
  PodUsageWire,
  PodWirePart
} from './rpc-pod-chat-usage-wire'

type HostParts = { roster: PodWirePart<PodUsageRoster>; target: PodWirePart<PodUsageTarget> }
type GeminiParts = {
  accounts: PodWirePart<PodUsageAntigravityRoster>
  target: PodWirePart<PodUsageTarget>
}

export type PodUsageRosterParts = { claude: HostParts; chatgpt: HostParts; gemini: GeminiParts }

/** Where each provider's roster stood when a list was asked. */
export type PodUsageRosterTicket = Readonly<Record<PodUsageProviderId, number>>

function partsOf(wire: PodUsageWire): PodUsageRosterParts {
  const limits = wire.rateLimits
  return {
    claude: { roster: wire.claude, target: limits.claudeTarget },
    chatgpt: { roster: wire.codex, target: limits.codexTarget },
    gemini: { accounts: limits.antigravityAccounts, target: limits.antigravityTarget }
  }
}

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

/** The snapshot with each provider's roster replaced by the one in force; Gemini's saved logins
 *  keep the snapshot's own readings of them. */
function compose(wire: PodUsageWire, parts: PodUsageRosterParts): PodUsageWire {
  const listed = parts.gemini.accounts
  const incoming = wire.rateLimits.antigravityAccounts
  const readings = new Map(
    incoming.kind === 'ok'
      ? incoming.value.map((entry) => [entry.accountId, entry.rateLimits ?? null])
      : []
  )
  return {
    claude: parts.claude.roster,
    codex: parts.chatgpt.roster,
    rateLimits: {
      ...wire.rateLimits,
      claudeTarget: parts.claude.target,
      codexTarget: parts.chatgpt.target,
      antigravityTarget: parts.gemini.target,
      antigravityAccounts:
        listed.kind === 'ok'
          ? {
              kind: 'ok',
              value: listed.value.map((entry) => ({
                ...entry,
                rateLimits: readings.get(entry.accountId) ?? null
              }))
            }
          : listed
    }
  }
}

export type PodUsageRosterTake = {
  /** The snapshot as it is to be read: its readings, every provider's roster in force. */
  wire: PodUsageWire
  /** Each provider whose roster in this snapshot is the one in force (it moved it, or matches it). */
  current: ReadonlySet<PodUsageProviderId>
  /** Every provider's roster in the snapshot was taken. */
  whole: boolean
}

export function createPodUsageRosters() {
  let shown: PodUsageRosterParts | null = null
  const order: Record<PodUsageProviderId, number> = { claude: 0, chatgpt: 0, gemini: 0 }
  /** The open stream's own last roster per provider; null until its first frame. */
  let streamKeys: Record<PodUsageProviderId, string> | null = null

  const take = (
    wire: PodUsageWire,
    moves: (id: PodUsageProviderId, key: string) => boolean
  ): PodUsageRosterTake => {
    const incoming = partsOf(wire)
    const next: PodUsageRosterParts = shown ? { ...shown } : incoming
    let whole = true
    for (const id of POD_USAGE_PROVIDERS) {
      const moved = moves(id, keyOf(incoming, id))
      if (!shown || moved) {
        Object.assign(next, { [id]: incoming[id] })
      } else {
        whole = false
      }
    }
    shown = next
    const current = new Set(
      POD_USAGE_PROVIDERS.filter((id) => keyOf(incoming, id) === keyOf(next, id))
    )
    return { wire: compose(wire, next), current, whole }
  }

  return {
    ticket: (): PodUsageRosterTicket => ({ ...order }),
    /** A stream frame: a provider's roster moves where the stream's own changed. */
    takeStream(wire: PodUsageWire): PodUsageRosterTake {
      const last = streamKeys
      const keys = { claude: '', chatgpt: '', gemini: '' }
      const taken = take(wire, (id, key) => {
        keys[id] = key
        order[id] += 1
        return last === null || last[id] !== key
      })
      streamKeys = keys
      return taken
    },
    /** A list's answer: a provider's roster moves where nothing moved it since it was asked, and
     *  never for `keep` (a switch the host confirmed, whose answer already moved it). */
    takeList(
      wire: PodUsageWire,
      ticket: PodUsageRosterTicket,
      keep?: PodUsageProviderId
    ): PodUsageRosterTake {
      return take(wire, (id) => {
        if (id === keep || order[id] !== ticket[id]) {
          return false
        }
        order[id] += 1
        return true
      })
    },
    /** A Claude or ChatGPT switch's answer: the host's roster right after it. */
    takeSelected(id: 'claude' | 'chatgpt', roster: PodUsageRoster) {
      if (shown) {
        shown = { ...shown, [id]: { ...shown[id], roster: { kind: 'ok', value: roster } } }
        order[id] += 1
      }
    },
    /** A Gemini switch's answer: who agy is signed in to now, and who is selected. */
    takeGeminiSelected(state: AntigravityAccountState) {
      const accounts = shown?.gemini.accounts
      if (shown && accounts?.kind === 'ok') {
        const value = accounts.value.map((entry) => ({
          ...entry,
          active: entry.accountId === state.activeAccountId,
          selected: entry.accountId === state.selectedAccountId
        }))
        shown = { ...shown, gemini: { ...shown.gemini, accounts: { kind: 'ok', value } } }
        order.gemini += 1
      }
    },
    /** Gemini's saved logins were read again: lists asked before no longer move its roster. */
    noteGemini() {
      order.gemini += 1
    },
    /** A provider's roster in force as text: any change to it (a login listed or gone, renamed,
     *  in use, selected, signed in or out) moves it. */
    markOf(id: PodUsageProviderId): string {
      return shown ? keyOf(shown, id) : ''
    },
    /** The last readings under the rosters in force now. */
    compose(wire: PodUsageWire): PodUsageWire {
      return shown ? compose(wire, shown) : wire
    },
    /** A stream opened again: its first frame moves every roster. */
    streamOpened() {
      streamKeys = null
    }
  }
}

export type PodUsageRosters = ReturnType<typeof createPodUsageRosters>
