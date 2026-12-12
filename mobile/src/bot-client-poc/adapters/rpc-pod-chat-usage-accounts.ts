// Every login of a provider the usage sheet compares, each with its own reading. A reading is found
// by the login its stamp names (the shared `indexAccountUsageObservations`, as the official Accounts
// screen finds it), never by the order of the host's lists, so no login ever shows another's
// numbers. Only the host's own logins are listed (a WSL target keeps the one card), and only where
// there are two or more to pick. Names are the host's: a given name first, else the email; System
// default is システム既定. Names are cleaned of control and direction marks; a name, organisation
// or workspace that is an id, a folder path or one of the host's internal names is never shown
// (the next name in line is). Two rows nothing on the screen tells apart can't be picked. A row
// whose PC needs a sign-in says so in its reading, which the merge keeps until a reading of that
// login says otherwise, so a snapshot that only leaves the reading out never makes it pickable;
// Claude's System default known to have no login is held apart from its reading.
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../src/shared/agent-accounts/host-system-default-usage'
import {
  getObservedAccountUsage,
  indexAccountUsageObservations
} from '../../../../src/shared/agent-usage/rate-limits/account-usage-observations'
import type {
  PodUsageAccount,
  PodUsageAccountList,
  PodUsageProvider,
  PodUsageReadingView
} from '../core/pod-usage-model'
import type { PodAccountKeyIssuer } from './rpc-pod-chat-usage-keys'
import {
  podCodexSystemSignedIn,
  podKnownIds,
  podShownEmail,
  podShownName,
  podSavedIdentity,
  podSystemIdentity
} from './rpc-pod-chat-usage-labels'
import { hostGroups, providerOf, unstamped } from './rpc-pod-chat-usage-rows'
import type {
  PodUsageInactive,
  PodUsageReading,
  PodUsageRoster,
  PodUsageTarget
} from './rpc-pod-chat-usage-wire'

/** What a projection needs besides the snapshot: the keys of this connection's logins, the marks
 *  of whose login a card reads, whether Claude's System default on the host is known to have no
 *  login (rpc-pod-chat-usage-signin), and the host's list of saved Google logins (read on its own)
 *  with whether this phone may switch them. */
export type PodUsageProjectionContext = {
  keyFor: PodAccountKeyIssuer
  markFor: (slot: string) => string
  claudeSystemSignedOut: boolean
  gemini: {
    listed: {
      accounts: readonly { id: string; email: string | null }[]
      restoresSelectionAtLaunch?: true
    } | null
    switchable: boolean
  }
}

let looseKeys = 0
/** For a projection read on its own (tests): keys and marks that name nothing, no Google logins. */
export const POD_USAGE_NO_CONTEXT: PodUsageProjectionContext = {
  keyFor: () => {
    looseKeys += 1
    return `login-0-0-${looseKeys}`
  },
  markFor: () => {
    looseKeys += 1
    return `mark-0-${looseKeys}`
  },
  claudeSystemSignedOut: false,
  gemini: { listed: null, switchable: false }
}

export function podViewOf(reading: PodUsageReadingView): PodUsageReadingView {
  const { state, groups, issue, updatedAt, resetCredits } = reading
  return { state, groups, issue, updatedAt, resetCredits }
}

export const POD_USAGE_UNREAD: PodUsageReadingView = {
  state: 'unread',
  groups: [],
  issue: null,
  updatedAt: null,
  resetCredits: null
}

function noReading(fetching: boolean): PodUsageReadingView {
  return fetching ? { ...POD_USAGE_UNREAD, state: 'loading' } : POD_USAGE_UNREAD
}

/** What keeps a row from being picked whatever its reading says: a sign-in the PC needs first, the
 *  same login as another row, or nothing on the screen to tell it from another row. */
export type PodUsageHold = 'needs-sign-in' | 'shared' | 'same-name' | null

/** A provider's logins as one snapshot lists them, with each row's hold by its key; the merge
 *  settles each row again once its reading is merged. */
export type PodUsageListed = {
  list: PodUsageAccountList
  holds: ReadonlyMap<string, PodUsageHold>
}

export const POD_USAGE_NO_HOLDS: ReadonlyMap<string, PodUsageHold> = new Map()

/** One provider as one snapshot reads it: its card, whose login the card reads (the whole tuple,
 *  null where unknown), the holds of its listed logins, and whether the card's reading carries no
 *  owner's stamp (Antigravity's, which the host doesn't always stamp). */
export type PodUsageProjected = {
  provider: PodUsageProvider
  slot: string | null
  holds: ReadonlyMap<string, PodUsageHold>
  unowned?: boolean
}

/** Whether each row can be picked: its hold, else (a login other than the one in use) a reading
 *  that says the PC needs a sign-in first. */
export function podSettleAccounts(
  accounts: PodUsageAccountList,
  holds: ReadonlyMap<string, PodUsageHold>
): PodUsageAccountList {
  return {
    ...accounts,
    list: accounts.list.map((account) => {
      const hold = holds.get(account.key) ?? null
      const blocked =
        hold ?? (!account.active && account.reading.issue === 'sign-in' ? 'needs-sign-in' : null)
      return blocked === account.blocked ? account : { ...account, blocked }
    })
  }
}

type HostListInput = {
  id: 'claude' | 'chatgpt'
  provider: 'claude' | 'codex'
  roster: PodUsageRoster
  target: PodUsageTarget
  /** The login the host uses for the target (null: System default). */
  activeId: string | null
  /** The reading in the provider's own slot, and the cached ones of the others. */
  active: PodUsageReading | null
  inactive: PodUsageInactive
  /** The provider's card: the reading of the login in use, as the projection chose it. */
  activeView: PodUsageReadingView
  keyFor: PodAccountKeyIssuer
  /** Claude's System default is known to have no login (rpc-pod-chat-usage-signin). */
  systemSignedOut: boolean
}

/** A listed login while the list is built: where it sorts, and what holds it. */
export type PodUsageRow = PodUsageAccount & { order: number; hold: PodUsageHold }

const runtimeOf = (account: PodUsageRoster['accounts'][number]) =>
  account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host'

/** Claude's System default read with no credentials found reads as not set up, whatever status
 *  the host gave it (`error` where a refresh token is left): whether a login is there is the
 *  sign-in watch's to say, which holds the row apart until someone signs in there again. */
function noCredentialsUnset(reading: PodUsageReading | null): PodUsageReading | null {
  return reading?.status === 'error' && reading.usageMetadata?.failureKind === 'missing-credentials'
    ? { ...reading, status: 'unavailable' }
    : reading
}

/** Claude's or ChatGPT's logins on the host itself: its saved accounts and System default. */
export function hostAccountList(input: HostListInput): PodUsageListed | null {
  const { id, provider, roster, activeId, keyFor } = input
  if (input.target.runtime !== 'host') {
    return null
  }
  const saved = roster.accounts.filter((account) => runtimeOf(account) === 'host')
  if (activeId !== null && !saved.some((account) => account.id === activeId)) {
    return null
  }
  const ids = podKnownIds(roster)
  const ownReadings = (reading: PodUsageReading | null | undefined) =>
    reading && reading.provider === provider && !reading.usageMetadata?.invalidAttribution
      ? reading
      : null
  const observations = indexAccountUsageObservations(
    ownReadings(input.active),
    input.inactive.map((entry) => ({
      accountId: entry.accountId,
      rateLimits: ownReadings(entry.rateLimits)
    }))
  )
  const cached = new Map(input.inactive.map((entry) => [entry.accountId, entry]))
  const readingOf = (reading: PodUsageReading | null, fetching: boolean) =>
    reading ? podViewOf(providerOf(id, reading, hostGroups(id, reading))) : noReading(fetching)

  // A saved Claude account without a login of its own runs on System default's: one login, shown
  // once (the one in use, else System default), the others saying so instead of their numbers.
  const sharedInUse = saved.some(
    (account) => account.id === activeId && account.runsOnSystemDefault
  )
  const emails = saved.map((account) => podShownEmail(account.email, ids)?.toLowerCase() ?? null)
  const rows: PodUsageRow[] = saved.map((account, index) => {
    const active = account.id === activeId
    const displayName = podShownName(account.displayName, ids)
    const email = podShownEmail(account.email, ids)
    const twin =
      emails[index] !== null && emails.filter((each) => each === emails[index]).length > 1
    const organisation = twin
      ? podShownName(provider === 'claude' ? account.organizationName : account.workspaceLabel, ids)
      : null
    const detail = [displayName ? email : null, organisation].filter(Boolean).join(' ・ ')
    const entry = cached.get(account.id)
    const reading = active
      ? podViewOf(input.activeView)
      : readingOf(
          getObservedAccountUsage(observations, {
            accountId: account.id,
            runtime: 'host',
            wslDistro: null
          }),
          entry?.isFetching === true
        )
    const shared = provider === 'claude' && account.runsOnSystemDefault === true && !active
    return {
      key: keyFor({
        provider: id,
        accountId: account.id,
        identity: podSavedIdentity(provider, account, roster)
      }),
      kind: 'saved',
      name: displayName ?? email ?? '保存済みのアカウント',
      detail: detail || null,
      active,
      blocked: null,
      hold: shared ? 'shared' : account.needsSignIn ? 'needs-sign-in' : null,
      reading: shared ? POD_USAGE_UNREAD : reading,
      order: active ? 0 : 1 + index
    }
  })

  // ChatGPT's System default is listed while it is in use, or while the host holds a login there.
  const systemActive = activeId === null
  const systemSignedIn = provider === 'claude' || podCodexSystemSignedIn(roster)
  if (systemActive || systemSignedIn) {
    const usageId = HOST_SYSTEM_DEFAULT_USAGE_IDS[provider]
    const entry = cached.get(usageId)
    const raw =
      getObservedAccountUsage(observations, {
        accountId: null,
        runtime: 'host',
        wslDistro: null
      }) ?? unstamped(ownReadings(entry?.rateLimits))
    const reading = systemActive
      ? podViewOf(input.activeView)
      : readingOf(provider === 'claude' ? noCredentialsUnset(raw) : raw, entry?.isFetching === true)
    const email = podShownEmail(
      provider === 'claude' ? roster.systemDefaultEmail : roster.systemDefault?.email,
      ids
    )
    // Claude's System default known to have no login: the phone can't tell a login is there to
    // switch to (an API key may be in use), so it isn't one to pick until one shows.
    const noLogin = provider === 'claude' && !systemActive && input.systemSignedOut
    rows.push({
      key: keyFor({
        provider: id,
        accountId: null,
        identity: podSystemIdentity(provider, roster)
      }),
      kind: 'system-default',
      name: 'システム既定',
      detail: email,
      active: systemActive,
      blocked: null,
      hold: sharedInUse ? 'shared' : noLogin ? 'needs-sign-in' : null,
      reading: sharedInUse ? POD_USAGE_UNREAD : reading,
      order: systemActive ? 0 : 1 + saved.length
    })
  }
  return podListOf(rows, true)
}

/** Rows that read the same, name and second line, can't be picked: a screen reader and the
 *  question before a switch couldn't tell which one is meant. */
function holdSameNames(rows: PodUsageRow[]): void {
  const label = (row: PodUsageRow) =>
    JSON.stringify([row.name.toLowerCase(), row.detail?.toLowerCase() ?? null])
  const counts = new Map<string, number>()
  for (const row of rows) {
    counts.set(label(row), (counts.get(label(row)) ?? 0) + 1)
  }
  for (const row of rows) {
    if (!row.active && row.hold === null && (counts.get(label(row)) ?? 0) > 1) {
      row.hold = 'same-name'
    }
  }
}

/** A provider's list from its rows: only where two or more logins of their own are listed and
 *  one is in use. */
export function podListOf(rows: PodUsageRow[], switchable: boolean): PodUsageListed | null {
  // Two or more logins of their own: a row sharing another's login is not one to pick.
  const logins = rows.filter((row) => row.hold !== 'shared')
  if (logins.length < 2 || !rows.some((row) => row.active)) {
    return null
  }
  holdSameNames(rows)
  const holds = new Map(rows.map((row) => [row.key, row.hold]))
  const list = [...rows]
    .sort((left, right) => left.order - right.order)
    .map((row): PodUsageAccount => ({
      key: row.key,
      kind: row.kind,
      name: row.name,
      detail: row.detail,
      active: row.active,
      blocked: null,
      reading: row.reading
    }))
  return {
    list: podSettleAccounts(
      { switchable, held: false, checkFailed: false, revision: 0, list },
      holds
    ),
    holds
  }
}
