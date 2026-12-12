// Gemini's card and its saved Google logins from one snapshot: Antigravity's reading of the login
// in use, checked to be that login's, and the logins the host lists and the snapshot still names,
// each with its last reading where nothing says it is someone else's. A login's email is whatever
// the snapshot or the host's own list names it by (the snapshot may leave it out where the list
// doesn't): a reading stamped with another is someone else's. The logins are compared only where
// exactly one is in use and the host's list and the snapshot name each one by the same email:
// otherwise the phone can't tell who is in use or whose reading is whose, and switches nothing.
import type { PodUsageProvider, PodUsageReadingView } from '../core/pod-usage-model'
import {
  POD_USAGE_NO_HOLDS,
  POD_USAGE_UNREAD,
  podListOf,
  podViewOf,
  type PodUsageListed,
  type PodUsageProjected,
  type PodUsageProjectionContext,
  type PodUsageRow
} from './rpc-pod-chat-usage-accounts'
import type { PodAccountKeyIssuer } from './rpc-pod-chat-usage-keys'
import { podShownEmail } from './rpc-pod-chat-usage-labels'
import {
  blank,
  bucketGroups,
  hasWindows,
  mainGroup,
  providerOf,
  slotOf
} from './rpc-pod-chat-usage-rows'
import type { PodUsageAntigravityRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/**
 * Gemini: Antigravity's breakdown first (its own models, and the Claude and GPT models it serves),
 * then its two plain windows, then the Gemini CLI's, never the two added up. An Antigravity reading
 * that names another login than the one the host shows as active, or whose owner can't be
 * vouched for, is left out (as the official Antigravity section leaves it out). While the sheet
 * compares the saved Google logins, the card is the one in use's: the Gemini CLI's reading (another
 * login altogether) is never shown in its place.
 */
export function geminiProvider(
  wire: PodUsageWire,
  context: PodUsageProjectionContext
): PodUsageProjected {
  const limits = wire.rateLimits
  const target = limits.antigravityTarget.kind === 'ok' ? limits.antigravityTarget.value : null
  const roster = limits.antigravityAccounts.kind === 'ok' ? limits.antigravityAccounts.value : []
  const verifiable =
    limits.antigravity.kind !== 'invalid' &&
    (limits.antigravity.kind !== 'ok' ||
      limits.antigravity.value.usageMetadata?.unverifiableOwner !== true)
  const active = onlyActive(roster)
  const listed = context.gemini.listed
  // The phone lists the host's own Google logins only, those the latest snapshot still names, and
  // only while their owner can be told.
  const candidates =
    target?.runtime === 'host' && verifiable && listed
      ? listed.accounts.filter((account) => roster.some((each) => each.accountId === account.id))
      : []
  const comparing =
    active !== null &&
    candidates.length >= 2 &&
    candidates.some((account) => account.id === active.accountId) &&
    candidates.every((account) => podGeminiEmailsAgree(account, roster))
  const shown = geminiReading(wire, !comparing, listed)
  const listedRows =
    comparing && shown.slot !== null
      ? geminiAccountList({
          candidates,
          roster,
          activeId: active.accountId,
          activeView: shown.provider,
          switchable: context.gemini.switchable,
          restoresSelection: listed?.restoresSelectionAtLaunch === true,
          keyFor: context.keyFor
        })
      : null
  return {
    provider: {
      ...shown.provider,
      activeMark: shown.slot === null ? null : context.markFor(shown.slot),
      accounts: listedRows?.list ?? null
    },
    slot: shown.slot,
    holds: listedRows?.holds ?? POD_USAGE_NO_HOLDS,
    unowned: shown.unowned
  }
}

/** The one login the snapshot shows in use; null when none, or more than one (which can't be). */
function onlyActive(roster: PodUsageAntigravityRoster) {
  const actives = roster.filter((account) => account.active)
  return actives.length === 1 ? actives[0] : null
}

type GoogleList = PodUsageProjectionContext['gemini']['listed']

const emailKey = (email: string | null | undefined) => email?.trim().toLowerCase() || null

/** Every email a login is named by: the snapshot's and the host's own list's, where they name one
 *  (lower case, each once, in order). */
function emailsOf(
  entry: { email?: string | null } | null | undefined,
  own: { email: string | null } | null | undefined
): string[] {
  const named = [emailKey(entry?.email), emailKey(own?.email)].flatMap((email) =>
    email === null ? [] : [email]
  )
  return [...new Set(named)].sort()
}

/** The host's own list's entry for a login, where it has one. */
function ownEntry(listed: GoogleList, id: string | null) {
  return id === null ? undefined : listed?.accounts.find((account) => account.id === id)
}

/** A reading's owner stamp names the login by every email it is named by (or the stamp names
 *  none). */
function sameEmail(stamp: { email?: string | null }, emails: readonly string[]): boolean {
  const stamped = emailKey(stamp.email)
  return stamped === null || emails.every((email) => email === stamped)
}

/** The host's list and the snapshot name a login by the same email (or one of them names none). */
export function podGeminiEmailsAgree(
  account: { id: string; email: string | null },
  roster: PodUsageAntigravityRoster
): boolean {
  const listed = account.email?.trim().toLowerCase()
  const streamed = roster
    .find((entry) => entry.accountId === account.id)
    ?.email?.trim()
    .toLowerCase()
  return !listed || !streamed || listed === streamed
}

function geminiReading(
  wire: PodUsageWire,
  /** The Gemini CLI's reading may stand in (the plain card, not a saved login's). */
  cli: boolean,
  /** The host's own list of its Google logins, where it was read. */
  listed: GoogleList
): { provider: PodUsageProvider; slot: string | null; unowned: boolean } {
  const limits = wire.rateLimits
  if (limits.antigravity.kind === 'invalid' || limits.antigravityTarget.kind === 'invalid') {
    return { provider: blank('gemini', 'failed'), slot: null, unowned: false }
  }
  const antigravity = limits.antigravity.kind === 'ok' ? limits.antigravity.value : null
  const roster = limits.antigravityAccounts.kind === 'ok' ? limits.antigravityAccounts.value : []
  const activeAccount = onlyActive(roster)
  const activeId = activeAccount?.accountId ?? null
  const emails = emailsOf(activeAccount, ownEntry(listed, activeId))
  const stamp = antigravity?.usageMetadata?.account
  const owned =
    antigravity !== null &&
    antigravity.usageMetadata?.unverifiableOwner !== true &&
    (roster.length === 0 ||
      stamp === undefined ||
      (stamp.id !== null && stamp.id === activeId && sameEmail(stamp, emails)))
  const target = limits.antigravityTarget.kind === 'ok' ? limits.antigravityTarget.value : null
  // Whose card it is, by every email the login is named by: once the host's list names it where the
  // snapshot didn't, a card shown before is never kept as this one's.
  const slot = slotOf(['antigravity', target, activeId, emails])
  // A reading without the owner's stamp is taken as the login in use's, but never follows it to
  // another login (rpc-pod-chat-usage-merge).
  const unowned = antigravity !== null && stamp === undefined
  if (antigravity && !owned) {
    return { provider: blank('gemini', 'loading'), slot, unowned: false }
  }
  if (antigravity && hasWindows(antigravity)) {
    const buckets = antigravity.buckets ?? []
    const groups =
      buckets.length > 0
        ? bucketGroups(buckets)
        : mainGroup([
            ['five-hour', antigravity.session],
            ['weekly', antigravity.weekly]
          ])
    return { provider: providerOf('gemini', antigravity, groups), slot, unowned }
  }
  const gemini = cli && limits.gemini.kind === 'ok' ? limits.gemini.value : null
  if (gemini && hasWindows(gemini)) {
    const groups = mainGroup([
      ['five-hour', gemini.session],
      ['weekly', gemini.weekly]
    ])
    return {
      provider: providerOf('gemini', gemini, groups),
      slot: slotOf(['gemini', slot]),
      unowned: false
    }
  }
  // Neither has a window: Antigravity on its way or failed speaks first, then the Gemini CLI.
  if (antigravity && (antigravity.status === 'fetching' || antigravity.status === 'error')) {
    return { provider: providerOf('gemini', antigravity, []), slot, unowned }
  }
  if (!cli) {
    // The saved login in use hasn't been read yet: wait for its own reading.
    return { provider: blank('gemini', 'loading'), slot, unowned: false }
  }
  if (limits.gemini.kind === 'invalid') {
    return { provider: blank('gemini', 'failed'), slot: null, unowned: false }
  }
  const quiet = gemini ?? antigravity
  return quiet
    ? { provider: providerOf('gemini', quiet, []), slot, unowned: quiet === antigravity && unowned }
    : { provider: blank('gemini', 'not-set-up'), slot, unowned: false }
}

type GeminiListInput = {
  /** The saved Google logins both the host's list and the latest snapshot name, in the list's
   *  order: one the snapshot no longer names is gone. */
  candidates: readonly { id: string; email: string | null }[]
  /** The snapshot's own list of them, with each one's last reading. */
  roster: PodUsageAntigravityRoster
  /** The login the snapshot shows in use. */
  activeId: string
  activeView: PodUsageReadingView
  switchable: boolean
  /** New launches put the selected login back when another took agy's (the host says so). */
  restoresSelection: boolean
  keyFor: PodAccountKeyIssuer
}

/** A saved login's last reading, only when it is that login's: an Antigravity reading whose stamp
 *  names no one else (by id, nor by another email than the snapshot or the host's list names it
 *  by) and whose owner the host could vouch for (a reading without a stamp, as the host keeps its
 *  cache, counts for the login it is cached under). */
function cachedGeminiView(
  account: { id: string; email: string | null },
  entry: PodUsageAntigravityRoster[number] | undefined
): PodUsageReadingView {
  const id = account.id
  const last = entry?.rateLimits ?? null
  const metadata = last?.usageMetadata
  if (
    !last ||
    last.provider !== 'antigravity' ||
    !hasWindows(last) ||
    metadata?.invalidAttribution ||
    metadata?.unverifiableOwner === true ||
    (metadata?.account !== undefined &&
      (metadata.account.id !== id || !sameEmail(metadata.account, emailsOf(entry, account))))
  ) {
    return POD_USAGE_UNREAD
  }
  return podViewOf(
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
}

/** Gemini's saved Google logins, matched by id between the host's list and the snapshot's. Where
 *  agy's login moved off the selected one and new launches put it back, the two rows say so. */
export function geminiAccountList(input: GeminiListInput): PodUsageListed | null {
  const { activeId } = input
  const ids = new Set([
    ...input.candidates.map((account) => account.id.toLowerCase()),
    ...input.roster.map((entry) => entry.accountId.toLowerCase())
  ])
  const byId = new Map(input.roster.map((entry) => [entry.accountId, entry]))
  const selectedId = input.roster.find((entry) => entry.selected)?.accountId ?? null
  const moved =
    input.restoresSelection &&
    selectedId !== null &&
    selectedId !== activeId &&
    byId.has(selectedId)
  const rows: PodUsageRow[] = input.candidates.map((account, index) => {
    const entry = byId.get(account.id)
    const active = account.id === activeId
    const email = podShownEmail(account.email ?? entry?.email, ids)
    return {
      // Who the login is by every email it is named by, shown or not (an email the sheet doesn't
      // show still tells one sign-in from another): once one is named, nothing read of the login
      // before carries over.
      key: input.keyFor({
        provider: 'gemini',
        accountId: account.id,
        identity: emailsOf(entry, account)
      }),
      kind: 'saved',
      name: email ?? '保存済みの Google アカウント',
      detail: moved
        ? account.id === selectedId
          ? '次の起動で使われます'
          : active
            ? 'いまのログイン'
            : null
        : null,
      active,
      blocked: null,
      hold: null,
      reading: active ? podViewOf(input.activeView) : cachedGeminiView(account, entry),
      order: active ? 0 : 1 + index
    }
  })
  return podListOf(rows, input.switchable)
}
