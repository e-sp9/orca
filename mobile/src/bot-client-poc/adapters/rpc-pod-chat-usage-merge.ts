// How the stream's snapshots, PodChat's own `accounts.list` answers and a switch's answer make one
// usage. Each projection arrives read under the rosters in force (rpc-pod-chat-usage-roster), so
// who is listed, who is in use and under which names always follow the newest; only the readings
// are merged here:
// - The card (the reading of the login in use) keeps the newer of two readings of the same login.
//   A list asked before the stream changed that reading, or before the login in use changed, never
//   replaces it, and an answer whose own roster isn't the one in force (it names no reading of the
//   login in use) never blanks it.
// - Each other login keeps whichever reading is newer by its own time, and a login coming into use
//   brings its newest reading along. A reading that says the PC needs a sign-in stays until a
//   reading of that login says otherwise (read fine, or failing for another reason): a snapshot
//   that only leaves it out, or a read on its way, never makes the login pickable.
// - A card whose reading names no owner (Antigravity's, unstamped) is the login in use's only:
//   once another login comes into use, neither that login nor the previous one shows it, and the
//   card waits for a reading taken after it.
// Whether each row can be picked is settled again once its reading is merged.
import {
  POD_USAGE_PROVIDERS,
  type PodUsageProvider,
  type PodUsageProviderId,
  type PodUsageReadingView
} from '../core/pod-usage-model'
import { podSettleAccounts, type PodUsageHold } from './rpc-pod-chat-usage-accounts'
import type { PodUsageProjection } from './rpc-pod-chat-usage-projection'

/** When a list request was asked: the merge's count of answers so far, its own number on the
 *  rosters' clock, and the stream it was asked on (an answer asked on another changes nothing). */
export type PodUsageListTicket = { at: number; rosters: number; stream: number }

type Source =
  | { kind: 'stream' }
  | { kind: 'list'; ticket: PodUsageListTicket }
  /** A roster moved without new readings (a switch's answer, Gemini's saved logins read again). */
  | { kind: 'roster' }

function newer(next: PodUsageReadingView, kept: PodUsageReadingView): boolean {
  return next.updatedAt !== null && (kept.updatedAt === null || next.updatedAt > kept.updatedAt)
}

function older(next: PodUsageReadingView, kept: PodUsageReadingView): boolean {
  return next.updatedAt !== null && kept.updatedAt !== null && next.updatedAt < kept.updatedAt
}

const empty = (view: PodUsageReadingView) => view.updatedAt === null && view.groups.length === 0

const LOADING: PodUsageReadingView = {
  state: 'loading',
  groups: [],
  issue: null,
  updatedAt: null,
  resetCredits: null
}

function readingOf(provider: PodUsageReadingView): PodUsageReadingView {
  const { state, groups, issue, updatedAt, resetCredits } = provider
  return { state, groups, issue, updatedAt, resetCredits }
}

/** A row's reading from two answers: the newer one, but a sign-in the PC needs stays until a
 *  reading of the login says otherwise. */
function rowReading(
  own: PodUsageReadingView,
  kept: PodUsageReadingView | undefined
): PodUsageReadingView {
  if (!kept) {
    return own
  }
  if (kept.issue === 'sign-in' && own.issue === null && own.state !== 'ready') {
    return kept
  }
  return newer(kept, own) ? kept : own
}

/** A login coming into use: its own new reading, or the one it had as another login if newer. */
function newestOnArrival(
  own: PodUsageReadingView,
  after: PodUsageProvider,
  shown: PodUsageProvider
): PodUsageReadingView {
  const key = after.accounts?.list.find((account) => account.active)?.key
  const earlier = key
    ? shown.accounts?.list.find((account) => account.key === key)?.reading
    : undefined
  return earlier && newer(earlier, own) ? earlier : own
}

/** The chosen card over the newest login list, each other login's reading the newer of the two
 *  answers' (never `skip`'s, a card whose reading named no owner), and each row's pick settled on
 *  the reading it ends up with. */
function withReadings(
  chosen: PodUsageProvider,
  other: PodUsageProvider,
  holds: ReadonlyMap<string, PodUsageHold>,
  skip: string | undefined
): PodUsageProvider {
  if (!chosen.accounts) {
    return chosen
  }
  const elsewhere = new Map<string, PodUsageReadingView>(
    (other.accounts?.list ?? []).flatMap((account) =>
      account.key === skip ? [] : [[account.key, account.reading] as const]
    )
  )
  const list = chosen.accounts.list.map((account) => {
    if (account.active) {
      return { ...account, reading: readingOf(chosen) }
    }
    if (holds.get(account.key) === 'shared') {
      return account
    }
    const reading = rowReading(account.reading, elsewhere.get(account.key))
    return reading === account.reading ? account : { ...account, reading }
  })
  return { ...chosen, accounts: podSettleAccounts({ ...chosen.accounts, list }, holds) }
}

export function createPodUsageMerge() {
  let kept: PodUsageProjection | null = null
  let lastStream: PodUsageProjection | null = null
  /** Every answer taken so far, of any kind. */
  let taken = 0
  /** When a stream frame's card was last taken, per provider. */
  const streamed: Partial<Record<PodUsageProviderId, number>> = {}
  /** When the login in use last changed, per provider. */
  const moved: Partial<Record<PodUsageProviderId, number>> = {}
  /** A card's reading without an owner no newer than this was the previous login's, per provider. */
  const bar: Partial<Record<PodUsageProviderId, number>> = {}

  const take = (
    next: PodUsageProjection,
    source: Source,
    /** The providers whose roster in this answer is the one in force. */
    current: ReadonlySet<PodUsageProviderId>
  ) => {
    taken += 1
    const before = kept
    const previousStream = source.kind === 'stream' ? lastStream : null
    if (source.kind === 'stream') {
      lastStream = next
    }
    if (!before) {
      kept = next
      for (const id of POD_USAGE_PROVIDERS) {
        if (source.kind === 'stream') {
          streamed[id] = taken
        }
        moved[id] = taken
      }
      return next.providers
    }
    const unowned: Record<PodUsageProviderId, boolean> = {
      claude: false,
      chatgpt: false,
      gemini: false
    }
    const providers = POD_USAGE_PROVIDERS.map((id, index) => {
      const shown = before.providers[index]
      const sameSlot = before.slots[id] !== null && before.slots[id] === next.slots[id]
      if (!sameSlot && before.unowned[id]) {
        bar[id] = Math.max(bar[id] ?? -Infinity, shown.updatedAt ?? -Infinity)
      }
      const limit = bar[id]
      const barred =
        next.unowned[id] &&
        limit !== undefined &&
        !(next.providers[index].updatedAt !== null && next.providers[index].updatedAt > limit)
      if (next.unowned[id] && !barred) {
        delete bar[id]
      }
      const after = barred ? { ...next.providers[index], ...LOADING } : next.providers[index]
      let keepCard: boolean
      if (!sameSlot) {
        keepCard = false
      } else if (
        barred ||
        older(after, shown) ||
        (!current.has(id) && empty(after) && !empty(shown))
      ) {
        keepCard = true
      } else if (source.kind === 'stream') {
        // A frame repeating the stream's last reading of the card leaves a newer list answer be.
        const previous = previousStream?.providers[index]
        keepCard =
          previous !== undefined &&
          previousStream?.slots[id] === next.slots[id] &&
          JSON.stringify(readingOf(previous)) === JSON.stringify(readingOf(after))
      } else if (source.kind === 'list') {
        // A newer time can supersede a stream reading, but a list asked before the login in use
        // changed (even away and back) never speaks for it.
        const { at } = source.ticket
        keepCard = (moved[id] ?? -1) > at || ((streamed[id] ?? -1) > at && !newer(after, shown))
      } else {
        keepCard = true
      }
      if (source.kind === 'stream' && !keepCard) {
        streamed[id] = taken
      }
      if (!sameSlot) {
        moved[id] = taken
      }
      const own = readingOf(after)
      const card = keepCard ? readingOf(shown) : sameSlot ? own : newestOnArrival(own, after, shown)
      unowned[id] = keepCard ? before.unowned[id] : card === own && next.unowned[id] && !barred
      // The previous card's reading named no owner: it stays with no login once another is in use.
      const skip =
        !sameSlot && before.unowned[id]
          ? shown.accounts?.list.find((account) => account.active)?.key
          : undefined
      return withReadings({ ...after, ...card }, shown, next.holds[id], skip)
    })
    kept = { providers, slots: next.slots, holds: next.holds, unowned }
    return providers
  }

  return {
    /** How many answers were taken: a list asked now is told from those. */
    at: () => taken,
    takeStream: (next: PodUsageProjection, current: ReadonlySet<PodUsageProviderId>) =>
      take(next, { kind: 'stream' }, current),
    takeList: (
      next: PodUsageProjection,
      ticket: PodUsageListTicket,
      current: ReadonlySet<PodUsageProviderId>
    ) => take(next, { kind: 'list', ticket }, current),
    takeRoster: (next: PodUsageProjection) =>
      take(next, { kind: 'roster' }, new Set(POD_USAGE_PROVIDERS)),
    /** A stream opened again: its first frame is new, whatever the last one said. */
    streamOpened() {
      lastStream = null
    }
  }
}
