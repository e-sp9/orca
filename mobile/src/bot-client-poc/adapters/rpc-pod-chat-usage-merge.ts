// How the stream's snapshots and PodChat's own `accounts.list` answers make one usage: who is in
// use and under which names follows the answer the merge takes for that provider (the stream's
// newest, unless a list answered later about the same login), while each other login's reading
// keeps whichever of the two is newer by its own time, so a snapshot repeating the provider's card
// never drops another login's newer numbers. A list asked before a later list (or a stream frame)
// moved the selection never moves it back.
import {
  POD_USAGE_PROVIDERS,
  type PodUsageAccount,
  type PodUsageProvider,
  type PodUsageProviderId,
  type PodUsageReadingView
} from '../core/pod-usage-model'
import type { PodUsageProjection } from './rpc-pod-chat-usage-projection'

type StreamRevision = { reading: number; selection: number }
type StreamRevisions = Partial<Record<PodUsageProviderId, StreamRevision>>

/** When a list request was asked: the stream frames seen so far, and its place among lists. */
export type PodUsageListTicket = { startedAt: number; order: number }

function newer(next: PodUsageReadingView, kept: PodUsageReadingView): boolean {
  return next.updatedAt !== null && (kept.updatedAt === null || next.updatedAt > kept.updatedAt)
}

function older(next: PodUsageProvider, kept: PodUsageProvider): boolean {
  return next.updatedAt !== null && kept.updatedAt !== null && next.updatedAt < kept.updatedAt
}

function readingOf(provider: PodUsageProvider): PodUsageReadingView {
  const { state, groups, issue, updatedAt, resetCredits } = provider
  return { state, groups, issue, updatedAt, resetCredits }
}

/**
 * The chosen provider's login list, each other login's reading the newer of the two answers', and
 * the login in use reading what the provider's card reads.
 */
function withAccountReadings(chosen: PodUsageProvider, other: PodUsageProvider): PodUsageProvider {
  if (!chosen.accounts) {
    return chosen
  }
  const elsewhere = new Map<string, PodUsageReadingView>(
    (other.accounts?.list ?? []).map((account) => [account.key, account.reading])
  )
  const list = chosen.accounts.list.map((account): PodUsageAccount => {
    if (account.active) {
      return { ...account, reading: readingOf(chosen) }
    }
    const alternative = elsewhere.get(account.key)
    return alternative && account.blocked !== 'shared' && newer(alternative, account.reading)
      ? { ...account, reading: alternative }
      : account
  })
  return { ...chosen, accounts: { ...chosen.accounts, list } }
}

function mergePodUsage(
  kept: PodUsageProjection | null,
  next: PodUsageProjection,
  keep: (
    id: PodUsageProviderId,
    before: PodUsageProvider,
    after: PodUsageProvider,
    sameSlot: boolean
  ) => boolean
): PodUsageProjection {
  if (!kept) {
    return next
  }
  const providers: PodUsageProvider[] = []
  const slots: Record<PodUsageProviderId, string | null> = { ...next.slots }
  POD_USAGE_PROVIDERS.forEach((id, index) => {
    const before = kept.providers[index]
    const after = next.providers[index]
    const sameSlot = kept.slots[id] !== null && kept.slots[id] === next.slots[id]
    const keepBefore = (sameSlot && older(after, before)) || keep(id, before, after, sameSlot)
    providers.push(
      keepBefore ? withAccountReadings(before, after) : withAccountReadings(after, before)
    )
    if (keepBefore) {
      slots[id] = kept.slots[id]
    }
  })
  return { providers, slots }
}

export function createPodUsageMerge() {
  let kept: PodUsageProjection | null = null
  let lastStream: PodUsageProjection | null = null
  const revisions: StreamRevisions = {}
  let streamed = 0
  let lists = 0
  /** The list that last moved each provider's selection. */
  const listSelection: Partial<Record<PodUsageProviderId, number>> = {}

  const takeStream = (next: PodUsageProjection) => {
    streamed += 1
    const previous = lastStream ?? kept
    lastStream = next
    // A full snapshot (including one rebuilt from a delta) repeats other providers' readings.
    POD_USAGE_PROVIDERS.forEach((id, index) => {
      const switched = previous !== null && previous.slots[id] !== next.slots[id]
      const shown = kept?.providers[index]
      if (
        !switched &&
        shown &&
        kept?.slots[id] === next.slots[id] &&
        older(next.providers[index], shown)
      ) {
        return
      }
      if (
        switched ||
        !previous ||
        JSON.stringify(previous.providers[index]) !== JSON.stringify(next.providers[index])
      ) {
        revisions[id] = {
          reading: streamed,
          selection: switched ? streamed : (revisions[id]?.selection ?? 0)
        }
      }
    })
    kept = mergePodUsage(kept, next, (id) => revisions[id]?.reading !== streamed)
    return kept.providers
  }

  const takeList = (next: PodUsageProjection, ticket: PodUsageListTicket) => {
    const before = kept
    kept = mergePodUsage(kept, next, (id, shown, after, sameSlot) => {
      const revision = revisions[id]
      // A newer timestamp can supersede a stream reading, but cannot undo a selection change, and
      // an earlier list never undoes what a later one selected.
      return (
        (!sameSlot && (listSelection[id] ?? -1) > ticket.order) ||
        (!!revision &&
          (revision.selection > ticket.startedAt ||
            (revision.reading > ticket.startedAt && !(sameSlot && newer(after, shown)))))
      )
    })
    for (const id of POD_USAGE_PROVIDERS) {
      if (before && before.slots[id] !== kept.slots[id]) {
        listSelection[id] = ticket.order
      }
    }
    return kept.providers
  }

  /**
   * A login list learnt apart from the readings (Gemini's saved logins): only the lists change,
   * and only where the snapshot names the login in use the merge already shows.
   */
  const takeAccounts = (next: PodUsageProjection) => {
    if (!kept) {
      return null
    }
    const current = kept
    const providers = current.providers.map((shown, index) => {
      const id = POD_USAGE_PROVIDERS[index]
      const listed = next.providers[index]
      return current.slots[id] !== null && current.slots[id] === next.slots[id]
        ? withAccountReadings({ ...shown, accounts: listed.accounts ?? null }, shown)
        : shown
    })
    kept = { providers, slots: current.slots }
    return kept.providers
  }

  return {
    currentStreamRevision: () => streamed,
    /** Marks a list request as it is sent. */
    ticket: (): PodUsageListTicket => {
      lists += 1
      return { startedAt: streamed, order: lists }
    },
    takeStream,
    takeList,
    takeAccounts
  }
}
