// Whose login each of the host's readings is, checked the way the official Accounts and Home
// screens check it, before anything that could tell it is dropped: what reaches the screens names
// no plan or host-side provider, and an account only in the usage sheet's list of the logins to
// compare (rpc-pod-chat-usage-accounts), by its name and an opaque key.
import { getActiveCodexAccountIdForRateLimitTarget } from '../../../../src/shared/agent-accounts/codex/codex-reset-credit-scope'
import {
  getObservedAccountUsage,
  indexAccountUsageObservations
} from '../../../../src/shared/agent-usage/rate-limits/account-usage-observations'
import { claudeAccountDistroKey } from '../../../../src/shared/claude-account-identity'
import { resolveClaudeRuntimeSelection } from '../../../../src/shared/claude-runtime-selection'
import type { PodUsageProvider, PodUsageProviderId } from '../core/pod-usage-model'
import {
  POD_USAGE_NO_CONTEXT,
  geminiAccountList,
  hostAccountList,
  type PodUsageProjectionContext
} from './rpc-pod-chat-usage-accounts'
import type { PodAccountKeyIssuer } from './rpc-pod-chat-usage-keys'
import {
  blank,
  bucketGroups,
  hasWindows,
  hostGroups,
  mainGroup,
  providerOf,
  slotMark,
  unstamped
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

type Roster = PodUsageRoster
type Target = PodUsageTarget
type Inactive = PodUsageInactive
const HOST_TARGET: Target = { runtime: 'host', wslDistro: null }

function accountSelection(provider: 'claude' | 'codex', roster: Roster, target: Target) {
  const byRuntime = roster.activeAccountIdsByRuntime
  if (provider === 'claude') {
    return resolveClaudeRuntimeSelection(
      byRuntime ?? { host: roster.activeAccountId, wsl: {} },
      target
    )
  }
  return {
    kind: 'selected' as const,
    accountId: byRuntime
      ? getActiveCodexAccountIdForRateLimitTarget({
          codex: { accounts: [], activeAccountIdsByRuntime: byRuntime },
          rateLimits: { codexTarget: target }
        })
      : roster.activeAccountId
  }
}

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
): { reading: PodUsageReading | null; slot: string; managed?: boolean; activeId?: string | null } {
  const attributedActive = active?.usageMetadata?.invalidAttribution ? null : active
  const observations = indexAccountUsageObservations(
    attributedActive,
    inactive.map((entry) => ({
      accountId: entry.accountId,
      rateLimits:
        entry.rateLimits?.provider === provider &&
        !entry.rateLimits.usageMetadata?.invalidAttribution
          ? entry.rateLimits
          : null
    }))
  )
  const selection = accountSelection(provider, roster, target)
  if (selection.kind === 'conflict') {
    return { reading: null, slot: slotMark([provider, target, 'conflict']) }
  }
  const activeId = selection.accountId
  if (activeId !== null) {
    const account = roster.accounts.find((each) => each.id === activeId)
    if (!account) {
      return { reading: null, slot: slotMark([provider, target, 'missing', activeId]) }
    }
    const slot = {
      accountId: account.id,
      runtime: account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? null
    }
    const mark = slotMark([provider, slot])
    if (
      provider === 'claude' &&
      (slot.runtime !== target.runtime ||
        (target.runtime === 'wsl' &&
          target.wslDistro &&
          claudeAccountDistroKey(target.wslDistro) !== claudeAccountDistroKey(slot.wslDistro)))
    ) {
      return { reading: null, slot: slotMark([mark, target]) }
    }
    return {
      reading: getObservedAccountUsage(observations, slot),
      slot: mark,
      managed: true,
      activeId
    }
  }
  const stamp =
    attributedActive?.usageMetadata?.readingAccount ??
    attributedActive?.usageMetadata?.attemptedAccount
  const distro = target.runtime === 'wsl' ? (target.wslDistro ?? stamp?.wslDistro ?? null) : null
  const systemSlot = { accountId: null, runtime: target.runtime, wslDistro: distro }
  const observed = getObservedAccountUsage(observations, systemSlot)
  const provenance = active?.usageMetadata?.authProvenance
  const legacySystem = provider === 'claude' && target.runtime === 'host' && provenance === 'system'
  const legacyDefault =
    roster.accounts.length === 0 &&
    (provider === 'codex' || (target.runtime === 'host' && provenance === undefined))
  const legacy = legacySystem || legacyDefault ? unstamped(active) : null
  return { reading: observed ?? legacy, slot: slotMark([provider, systemSlot]), activeId: null }
}

function accountProvider(
  id: 'claude' | 'chatgpt',
  provider: 'claude' | 'codex',
  rosterPart: PodWirePart<Roster>,
  slotPart: PodWirePart<PodUsageReading>,
  targetPart: PodWirePart<Target>,
  inactivePart: PodWirePart<Inactive>,
  keyFor: PodAccountKeyIssuer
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
  const target = targetPart.kind === 'ok' ? targetPart.value : HOST_TARGET
  const inactive = inactivePart.kind === 'ok' ? inactivePart.value : []
  const { reading, slot, managed, activeId } = selectedReading(
    provider,
    roster,
    target,
    active,
    inactive
  )
  let shown: PodUsageProvider
  if (reading) {
    shown = providerOf(id, reading, hostGroups(id, reading))
  } else {
    // The selected login has no reading yet (a switch, a first fetch): wait for its own.
    const waiting =
      (provider === 'claude' && target.runtime === 'wsl' && managed) ||
      (active && active.status !== 'unavailable')
    shown = blank(id, waiting ? 'loading' : 'not-set-up')
  }
  const accounts =
    activeId === undefined
      ? null
      : hostAccountList({
          id,
          provider,
          roster,
          target,
          activeId,
          active: active?.usageMetadata?.invalidAttribution ? null : active,
          inactive,
          activeView: shown,
          keyFor
        })
  return { provider: { ...shown, activeMark: slot, accounts }, slot }
}

/**
 * Gemini: Antigravity's breakdown first (its own models, and the Claude and GPT models it serves),
 * then its two plain windows, then the Gemini CLI's, never the two added up. An Antigravity reading
 * that names another login than the one the host shows as active, or whose owner can't be
 * vouched for, is left out (as the official Antigravity section leaves it out).
 */
function geminiProvider(
  wire: PodUsageWire,
  context: PodUsageProjectionContext
): { provider: PodUsageProvider; slot: string | null } {
  const shown = geminiReading(wire)
  const limits = wire.rateLimits
  const target = limits.antigravityTarget.kind === 'ok' ? limits.antigravityTarget.value : null
  const roster = limits.antigravityAccounts.kind === 'ok' ? limits.antigravityAccounts.value : []
  const verifiable =
    limits.antigravity.kind !== 'invalid' &&
    (limits.antigravity.kind !== 'ok' ||
      limits.antigravity.value.usageMetadata?.unverifiableOwner !== true)
  // The phone lists the host's own Google logins only, and only while their owner can be told.
  const accounts =
    shown.slot !== null && target?.runtime === 'host' && verifiable && roster.length > 0
      ? geminiAccountList({
          listed: context.gemini.listed,
          roster,
          activeId: roster.find((account) => account.active)?.accountId ?? null,
          activeView: shown.provider,
          switchable: context.gemini.switchable,
          keyFor: context.keyFor
        })
      : null
  return { provider: { ...shown.provider, activeMark: shown.slot, accounts }, slot: shown.slot }
}

function geminiReading(wire: PodUsageWire): { provider: PodUsageProvider; slot: string | null } {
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
    return { provider: providerOf('gemini', gemini, groups), slot: slotMark(['gemini', slot]) }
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
    ? { provider: providerOf('gemini', quiet, []), slot }
    : { provider: blank('gemini', 'not-set-up'), slot }
}

/** The screens' rows from one snapshot: Claude, ChatGPT, Gemini, in that order. */
export function projectPodUsage(
  wire: PodUsageWire,
  context: PodUsageProjectionContext = POD_USAGE_NO_CONTEXT
): PodUsageProjection {
  const limits = wire.rateLimits
  const claude = accountProvider(
    'claude',
    'claude',
    wire.claude,
    limits.claude,
    limits.claudeTarget,
    limits.inactiveClaudeAccounts,
    context.keyFor
  )
  const chatgpt = accountProvider(
    'chatgpt',
    'codex',
    wire.codex,
    limits.codex,
    limits.codexTarget,
    limits.inactiveCodexAccounts,
    context.keyFor
  )
  const gemini = geminiProvider(wire, context)
  return {
    providers: [claude.provider, chatgpt.provider, gemini.provider],
    slots: { claude: claude.slot, chatgpt: chatgpt.slot, gemini: gemini.slot }
  }
}
