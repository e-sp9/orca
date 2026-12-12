// Every login of a provider the usage sheet compares, each with its own reading. A reading is found
// by the login its stamp names (the shared `indexAccountUsageObservations`, as the official Accounts
// screen finds it), never by the order of the host's lists, so no login ever shows another's
// numbers. Only the host's own logins are listed (a WSL target keeps the one card), and only where
// there are two or more to pick. Names are the host's: a given name first, else the email; System
// default is システム既定. Names are cleaned of control and direction marks, and an organisation or
// workspace that is only an id is never shown.
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../src/shared/agent-accounts/host-system-default-usage'
import {
  getObservedAccountUsage,
  indexAccountUsageObservations
} from '../../../../src/shared/agent-usage/rate-limits/account-usage-observations'
import type {
  PodUsageAccount,
  PodUsageAccountList,
  PodUsageReadingView
} from '../core/pod-usage-model'
import type { PodAccountKeyIssuer } from './rpc-pod-chat-usage-keys'
import {
  bucketGroups,
  hasWindows,
  hostGroups,
  mainGroup,
  providerOf,
  unstamped
} from './rpc-pod-chat-usage-rows'
import type {
  PodUsageAntigravityRoster,
  PodUsageInactive,
  PodUsageReading,
  PodUsageRoster,
  PodUsageTarget
} from './rpc-pod-chat-usage-wire'

/** What a projection needs besides the snapshot: the keys of this connection's logins, and the
 *  host's list of saved Google logins (read on its own) with whether this phone may switch them. */
export type PodUsageProjectionContext = {
  keyFor: PodAccountKeyIssuer
  gemini: {
    listed: { accounts: readonly { id: string; email: string | null }[] } | null
    switchable: boolean
  }
}

let looseKeys = 0
/** For a projection read on its own (tests): keys that name nothing, no Google logins. */
export const POD_USAGE_NO_CONTEXT: PodUsageProjectionContext = {
  keyFor: () => {
    looseKeys += 1
    return `login-${looseKeys}`
  },
  gemini: { listed: null, switchable: false }
}

/** Control characters, direction marks and invisible joiners: a name could reorder or hide words. */
function hidden(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xad ||
    code === 0x61c ||
    code === 0x180e ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  )
}

const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f-]{20,})$/i

/** A name or an email as the sheet may show it; null when nothing readable is left. */
export function podLoginLabel(value: string | null | undefined, max = 120): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const cleaned = Array.from(value, (char) => (hidden(char.codePointAt(0) ?? 0) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned ? cleaned.slice(0, max) : null
}

/** An organisation or workspace name, unless it is only an id. */
function readableOrganisation(value: string | null | undefined): string | null {
  const label = podLoginLabel(value)
  return label && !ID_LIKE.test(label) ? label : null
}

function viewOf(reading: PodUsageReadingView): PodUsageReadingView {
  const { state, groups, issue, updatedAt, resetCredits } = reading
  return { state, groups, issue, updatedAt, resetCredits }
}

const UNREAD: PodUsageReadingView = {
  state: 'unread',
  groups: [],
  issue: null,
  updatedAt: null,
  resetCredits: null
}

function noReading(fetching: boolean): PodUsageReadingView {
  return fetching ? { ...UNREAD, state: 'loading' } : UNREAD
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
}

type Row = PodUsageAccount & { order: number }

/** Claude's or ChatGPT's logins on the host itself: its saved accounts and System default. */
export function hostAccountList(input: HostListInput): PodUsageAccountList | null {
  const { id, provider, roster, activeId, keyFor } = input
  if (input.target.runtime !== 'host') {
    return null
  }
  const saved = roster.accounts.filter(
    (account) => (account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host') === 'host'
  )
  if (activeId !== null && !saved.some((account) => account.id === activeId)) {
    return null
  }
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
    reading ? viewOf(providerOf(id, reading, hostGroups(id, reading))) : noReading(fetching)

  // A saved Claude account without a login of its own runs on System default's: one login, shown
  // once (the one in use, else System default), the others saying so instead of their numbers.
  const sharedInUse = saved.some(
    (account) => account.id === activeId && account.runsOnSystemDefault
  )
  const emails = saved.map((account) => podLoginLabel(account.email, 254)?.toLowerCase() ?? null)
  const rows: Row[] = saved.map((account, index) => {
    const active = account.id === activeId
    const displayName = podLoginLabel(account.displayName)
    const email = podLoginLabel(account.email, 254)
    const twin =
      emails[index] !== null && emails.filter((each) => each === emails[index]).length > 1
    const organisation = twin
      ? readableOrganisation(
          provider === 'claude' ? account.organizationName : account.workspaceLabel
        )
      : null
    const detail = [displayName ? email : null, organisation].filter(Boolean).join(' ・ ')
    const entry = cached.get(account.id)
    const reading = active
      ? viewOf(input.activeView)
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
      key: keyFor({ provider: id, accountId: account.id }),
      kind: 'saved',
      name: displayName ?? email ?? '保存済みのアカウント',
      detail: detail || null,
      active,
      blocked: shared
        ? 'shared'
        : account.needsSignIn || (!active && reading.issue === 'sign-in')
          ? 'needs-sign-in'
          : null,
      reading: shared ? UNREAD : reading,
      order: active ? 0 : 1 + index
    }
  })

  const systemActive = activeId === null
  const systemHasNoLogin = provider === 'codex' && roster.systemDefault?.hasAuth === false
  if (systemActive || !systemHasNoLogin) {
    const usageId = HOST_SYSTEM_DEFAULT_USAGE_IDS[provider]
    const entry = cached.get(usageId)
    const reading = systemActive
      ? viewOf(input.activeView)
      : readingOf(
          getObservedAccountUsage(observations, {
            accountId: null,
            runtime: 'host',
            wslDistro: null
          }) ?? unstamped(ownReadings(entry?.rateLimits)),
          entry?.isFetching === true
        )
    const email = podLoginLabel(
      provider === 'claude' ? roster.systemDefaultEmail : roster.systemDefault?.email,
      254
    )
    rows.push({
      key: keyFor({ provider: id, accountId: null }),
      kind: 'system-default',
      name: 'システム既定',
      detail: email,
      active: systemActive,
      blocked: sharedInUse
        ? 'shared'
        : !systemActive && reading.issue === 'sign-in'
          ? 'needs-sign-in'
          : null,
      reading: sharedInUse ? UNREAD : reading,
      order: systemActive ? 0 : 1 + saved.length
    })
  }
  return listOf(rows, true)
}

function listOf(rows: Row[], switchable: boolean): PodUsageAccountList | null {
  // Two or more logins of their own: a row sharing another's login is not one to pick.
  const logins = rows.filter((row) => row.blocked !== 'shared')
  if (logins.length < 2 || !rows.some((row) => row.active)) {
    return null
  }
  const list = [...rows]
    .sort((left, right) => left.order - right.order)
    .map((row): PodUsageAccount => ({
      key: row.key,
      kind: row.kind,
      name: row.name,
      detail: row.detail,
      active: row.active,
      blocked: row.blocked,
      reading: row.reading
    }))
  return { switchable, list }
}

type GeminiListInput = {
  /** The saved Google logins the host lists (`accounts.antigravityList`), null until read. */
  listed: { accounts: readonly { id: string; email: string | null }[] } | null
  /** The snapshot's own list of them, with each one's last reading. */
  roster: PodUsageAntigravityRoster
  /** The login the snapshot shows in use. */
  activeId: string | null
  activeView: PodUsageReadingView
  switchable: boolean
  keyFor: PodAccountKeyIssuer
}

/** Gemini's saved Google logins, matched by id between the host's list and the snapshot's. */
export function geminiAccountList(input: GeminiListInput): PodUsageAccountList | null {
  const { listed, activeId } = input
  if (!listed || listed.accounts.length < 2 || activeId === null) {
    return null
  }
  const cached = new Map(input.roster.map((entry) => [entry.accountId, entry.rateLimits ?? null]))
  const rows: Row[] = listed.accounts.map((account, index) => {
    const active = account.id === activeId
    const last = cached.get(account.id) ?? null
    const reading = active
      ? viewOf(input.activeView)
      : last && last.provider === 'antigravity' && hasWindows(last)
        ? viewOf(
            providerOf(
              'gemini',
              last,
              (last.buckets?.length ?? 0) > 0
                ? bucketGroups(last.buckets ?? [])
                : mainGroup([
                    ['five-hour', last.session],
                    ['weekly', last.weekly]
                  ])
            )
          )
        : UNREAD
    return {
      key: input.keyFor({ provider: 'gemini', accountId: account.id }),
      kind: 'saved',
      name: podLoginLabel(account.email, 254) ?? '保存済みの Google アカウント',
      detail: null,
      active,
      blocked: null,
      reading,
      order: active ? 0 : 1 + index
    }
  })
  return listOf(rows, input.switchable)
}
