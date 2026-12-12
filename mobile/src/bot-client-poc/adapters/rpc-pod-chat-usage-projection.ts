// Whose login each of the host's readings is, checked the way the official Accounts and Home
// screens check it, before anything that could tell it is dropped: what reaches the screens names
// no account, plan or host-side provider.
import { getActiveCodexAccountIdForRateLimitTarget } from '../../../../src/shared/agent-accounts/codex/codex-reset-credit-scope'
import {
  getObservedAccountUsage,
  indexAccountUsageObservations
} from '../../../../src/shared/agent-usage/rate-limits/account-usage-observations'
import type { PodUsageProvider, PodUsageProviderId } from '../core/pod-usage-model'
import {
  blank,
  bucketGroups,
  hasWindows,
  mainGroup,
  providerOf,
  slotMark
} from './rpc-pod-chat-usage-rows'
import type {
  PodUsageInactive,
  PodUsageReading,
  PodUsageRoster,
  PodUsageTarget,
  PodUsageWire,
  PodWirePart
} from './rpc-pod-chat-usage-wire'

/** What the adapter keeps of one projection: the screens' rows, and for each provider an opaque
 *  mark of whose login its reading is, so an older answer about the same login never replaces a
 *  newer one and an answer about another login always does. */
export type PodUsageProjection = {
  providers: readonly PodUsageProvider[]
  slots: Readonly<Record<PodUsageProviderId, string | null>>
}

function unstamped(reading: PodUsageReading | null): PodUsageReading | null {
  const metadata = reading?.usageMetadata
  return metadata?.readingAccount || metadata?.attemptedAccount || metadata?.authFailureAccount
    ? null
    : reading
}

type Roster = PodUsageRoster
type Target = PodUsageTarget
type Inactive = PodUsageInactive
const HOST_TARGET: Target = { runtime: 'host', wslDistro: null }

/**
 * The reading of the login the host has selected for its usage target, by the reading's own stamp
 * (never by which slot it sits in: the selection can change while a fetch is out), as the official
 * `getAccountUsageReadings` / `getSystemDefaultProviderUsage` and Home's cards choose it.
 */
function selectedReading(
  provider: 'claude' | 'codex',
  roster: Roster,
  target: Target,
  active: PodUsageReading | null,
  inactive: Inactive
): { reading: PodUsageReading | null; slot: string } {
  const observations = indexAccountUsageObservations(
    active,
    inactive.map((entry) => ({
      accountId: entry.accountId,
      rateLimits: entry.rateLimits?.provider === provider ? entry.rateLimits : null
    }))
  )
  const activeId =
    provider === 'codex' && roster.activeAccountIdsByRuntime
      ? getActiveCodexAccountIdForRateLimitTarget({
          codex: { accounts: [], activeAccountIdsByRuntime: roster.activeAccountIdsByRuntime },
          rateLimits: { codexTarget: target }
        })
      : roster.activeAccountId
  if (activeId !== null) {
    const account = roster.accounts.find((each) => each.id === activeId)
    if (!account) {
      return { reading: null, slot: slotMark([provider, 'missing', activeId]) }
    }
    const slot = {
      accountId: account.id,
      runtime: account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? null
    }
    return {
      reading: getObservedAccountUsage(observations, slot),
      slot: slotMark([provider, slot])
    }
  }
  const stamp = active?.usageMetadata?.readingAccount ?? active?.usageMetadata?.attemptedAccount
  const distro = target.runtime === 'wsl' ? (target.wslDistro ?? stamp?.wslDistro ?? null) : null
  const systemSlot = { accountId: null, runtime: target.runtime, wslDistro: distro }
  const observed =
    (roster.accounts.length === 0 ? unstamped(active) : null) ??
    getObservedAccountUsage(observations, systemSlot)
  // Older Claude hosts name the native login without a stamp.
  const legacy =
    provider === 'claude' &&
    target.runtime === 'host' &&
    active?.usageMetadata?.authProvenance === 'system'
      ? unstamped(active)
      : null
  return { reading: observed ?? legacy, slot: slotMark([provider, systemSlot]) }
}

function accountProvider(
  id: 'claude' | 'chatgpt',
  provider: 'claude' | 'codex',
  rosterPart: PodWirePart<Roster>,
  slotPart: PodWirePart<PodUsageReading>,
  targetPart: PodWirePart<Target>,
  inactivePart: PodWirePart<Inactive>
): { provider: PodUsageProvider; slot: string | null } {
  if (
    slotPart.kind === 'invalid' ||
    rosterPart.kind === 'invalid' ||
    targetPart.kind === 'invalid'
  ) {
    // Fail closed: a reading PodChat can't attribute could be another login's.
    return { provider: blank(id, 'failed'), slot: null }
  }
  const roster = rosterPart.kind === 'ok' ? rosterPart.value : null
  const active = slotPart.kind === 'ok' ? slotPart.value : null
  if (!roster || (!active && roster.accounts.length === 0)) {
    return { provider: blank(id, active ? 'failed' : 'not-set-up'), slot: null }
  }
  const { reading, slot } = selectedReading(
    provider,
    roster,
    targetPart.kind === 'ok' ? targetPart.value : HOST_TARGET,
    active,
    inactivePart.kind === 'ok' ? inactivePart.value : []
  )
  if (!reading) {
    // The selected login has no reading yet (a switch, a first fetch): wait for its own.
    const waiting = active && active.status !== 'unavailable'
    return { provider: blank(id, waiting ? 'loading' : 'not-set-up'), slot }
  }
  const groups =
    id === 'claude'
      ? mainGroup([
          ['five-hour', reading.session],
          ['weekly', reading.weekly],
          ['fable-weekly', reading.fableWeekly]
        ])
      : mainGroup([
          ['five-hour', reading.session],
          ['weekly', reading.weekly]
        ])
  return { provider: providerOf(id, reading, groups), slot }
}

/**
 * Gemini: Antigravity's breakdown first (its own models, and the Claude and GPT models it serves),
 * then its two plain windows, then the Gemini CLI's, never the two added up. An Antigravity reading
 * that names another login than the one the host shows as active, or whose owner can't be
 * vouched for, is left out (as the official Antigravity section leaves it out).
 */
function geminiProvider(wire: PodUsageWire): { provider: PodUsageProvider; slot: string | null } {
  const limits = wire.rateLimits
  if (limits.antigravity.kind === 'invalid' || limits.antigravityTarget.kind === 'invalid') {
    return { provider: blank('gemini', 'failed'), slot: null }
  }
  const antigravity = limits.antigravity.kind === 'ok' ? limits.antigravity.value : null
  const roster = limits.antigravityAccounts.kind === 'ok' ? limits.antigravityAccounts.value : []
  const activeId = roster.find((account) => account.active)?.accountId ?? null
  const stamp = antigravity?.usageMetadata?.account
  const owned =
    antigravity !== null &&
    antigravity.usageMetadata?.unverifiableOwner !== true &&
    (roster.length === 0 || stamp === undefined || stamp.id === activeId)
  const target = limits.antigravityTarget.kind === 'ok' ? limits.antigravityTarget.value : null
  const slot = slotMark(['antigravity', target, activeId])
  if (antigravity && !owned) {
    return { provider: blank('gemini', 'loading'), slot }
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
    return { provider: providerOf('gemini', antigravity, groups), slot }
  }
  const gemini = limits.gemini.kind === 'ok' ? limits.gemini.value : null
  if (gemini && hasWindows(gemini)) {
    const groups = mainGroup([
      ['five-hour', gemini.session],
      ['weekly', gemini.weekly]
    ])
    return { provider: providerOf('gemini', gemini, groups), slot: slotMark(['gemini']) }
  }
  // Neither has a window: Antigravity on its way or failed speaks first, then the Gemini CLI.
  if (antigravity && (antigravity.status === 'fetching' || antigravity.status === 'error')) {
    return { provider: providerOf('gemini', antigravity, []), slot }
  }
  if (limits.gemini.kind === 'invalid') {
    return { provider: blank('gemini', 'failed'), slot: null }
  }
  const quiet = gemini ?? antigravity
  return quiet
    ? { provider: providerOf('gemini', quiet, []), slot: null }
    : { provider: blank('gemini', 'not-set-up'), slot: null }
}

/** The screens' rows from one snapshot: Claude, ChatGPT, Gemini, in that order. */
export function projectPodUsage(wire: PodUsageWire): PodUsageProjection {
  const limits = wire.rateLimits
  const claude = accountProvider(
    'claude',
    'claude',
    wire.claude,
    limits.claude,
    limits.claudeTarget,
    limits.inactiveClaudeAccounts
  )
  const chatgpt = accountProvider(
    'chatgpt',
    'codex',
    wire.codex,
    limits.codex,
    limits.codexTarget,
    limits.inactiveCodexAccounts
  )
  const gemini = geminiProvider(wire)
  return {
    providers: [claude.provider, chatgpt.provider, gemini.provider],
    slots: { claude: claude.slot, chatgpt: chatgpt.slot, gemini: gemini.slot }
  }
}
