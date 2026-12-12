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
  POD_USAGE_NO_HOLDS,
  hostAccountList,
  type PodUsageHold,
  type PodUsageProjected,
  type PodUsageProjectionContext
} from './rpc-pod-chat-usage-accounts'
import { geminiProvider } from './rpc-pod-chat-usage-gemini-card'
import { podSavedIdentity, podSystemIdentity } from './rpc-pod-chat-usage-labels'
import { blank, hostGroups, providerOf, slotOf, unstamped } from './rpc-pod-chat-usage-rows'
import type {
  PodUsageInactive,
  PodUsageReading,
  PodUsageRoster,
  PodUsageTarget,
  PodUsageWire,
  PodWirePart
} from './rpc-pod-chat-usage-wire'

/** What the adapter keeps of one projection: the screens' rows; for each provider whose login its
 *  card reads (the whole tuple, in the adapter's memory only), so an older answer about the same
 *  login never replaces a newer one and an answer about another login always does; what keeps
 *  each listed login from being picked whatever its reading says; and each card whose reading
 *  names no owner, which never follows its login once another comes into use. */
export type PodUsageProjection = {
  providers: readonly PodUsageProvider[]
  slots: Readonly<Record<PodUsageProviderId, string | null>>
  holds: Readonly<Record<PodUsageProviderId, ReadonlyMap<string, PodUsageHold>>>
  unowned: Readonly<Record<PodUsageProviderId, boolean>>
}

type Roster = PodUsageRoster
type Target = PodUsageTarget
type Inactive = PodUsageInactive
const HOST_TARGET: Target = { runtime: 'host', wslDistro: null }

type Selection = { kind: 'selected'; accountId: string | null } | { kind: 'conflict' }

function accountSelection(provider: 'claude' | 'codex', roster: Roster, target: Target): Selection {
  const byRuntime = roster.activeAccountIdsByRuntime
  if (provider === 'claude') {
    return resolveClaudeRuntimeSelection(
      byRuntime ?? { host: roster.activeAccountId, wsl: {} },
      target
    )
  }
  if (!byRuntime) {
    // An older host names one selection, its own: a WSL target's isn't known.
    return target.runtime === 'host'
      ? { kind: 'selected', accountId: roster.activeAccountId }
      : { kind: 'conflict' }
  }
  return {
    kind: 'selected',
    accountId: getActiveCodexAccountIdForRateLimitTarget({
      codex: { accounts: [], activeAccountIdsByRuntime: byRuntime },
      rateLimits: { codexTarget: target }
    })
  }
}

const distroKey = (provider: 'claude' | 'codex', distro: string | null | undefined) =>
  provider === 'claude' ? claudeAccountDistroKey(distro) : (distro?.trim().toLowerCase() ?? '')

/**
 * The reading of the login the host has selected for its usage target, by the reading's own stamp
 * (never by which slot it sits in: the selection can change while a fetch is out), as the official
 * `getAccountUsageReadings` / `getSystemDefaultProviderUsage` and Home's cards choose it. A saved
 * Claude account that runs on System default's login is read under System default's stamp, as the
 * host stamps it.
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
    return { reading: null, slot: slotOf([provider, target, 'conflict']) }
  }
  const activeId = selection.accountId
  if (activeId !== null) {
    const account = roster.accounts.find((each) => each.id === activeId)
    if (!account) {
      return { reading: null, slot: slotOf([provider, target, 'missing', activeId]) }
    }
    const slot = {
      accountId: account.id,
      runtime: account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? null
    }
    const shared =
      provider === 'claude' && account.runsOnSystemDefault === true && slot.runtime === 'host'
    const mark = slotOf([provider, slot, podSavedIdentity(provider, account, roster), shared])
    if (
      slot.runtime !== target.runtime ||
      (target.runtime === 'wsl' &&
        target.wslDistro &&
        distroKey(provider, target.wslDistro) !== distroKey(provider, slot.wslDistro))
    ) {
      // A login of another runtime than the target's: its reading is not the target's.
      return { reading: null, slot: slotOf([mark, target]) }
    }
    const own = getObservedAccountUsage(observations, slot)
    const reading = shared
      ? (getObservedAccountUsage(observations, {
          accountId: null,
          runtime: 'host',
          wslDistro: null
        }) ?? own)
      : own
    return { reading, slot: mark, managed: true, activeId }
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
  return {
    reading: observed ?? legacy,
    slot: slotOf([provider, systemSlot, podSystemIdentity(provider, roster)]),
    activeId: null
  }
}

function accountProvider(
  id: 'claude' | 'chatgpt',
  provider: 'claude' | 'codex',
  rosterPart: PodWirePart<Roster>,
  slotPart: PodWirePart<PodUsageReading>,
  targetPart: PodWirePart<Target>,
  inactivePart: PodWirePart<Inactive>,
  context: PodUsageProjectionContext
): PodUsageProjected {
  if (
    slotPart.kind === 'invalid' ||
    rosterPart.kind === 'invalid' ||
    targetPart.kind === 'invalid'
  ) {
    // Fail closed: a reading PodChat can't attribute could be another login's.
    return { provider: blank(id, 'failed'), slot: null, holds: POD_USAGE_NO_HOLDS }
  }
  const roster = rosterPart.kind === 'ok' ? rosterPart.value : null
  const active = slotPart.kind === 'ok' ? slotPart.value : null
  if (!roster || (!active && roster.accounts.length === 0)) {
    return {
      provider: blank(id, active ? 'failed' : 'not-set-up'),
      slot: null,
      holds: POD_USAGE_NO_HOLDS
    }
  }
  // Left out by an older host: its host. (Null or unreadable failed closed above.)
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
  const listed =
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
          keyFor: context.keyFor,
          systemSignedOut: id === 'claude' && context.claudeSystemSignedOut
        })
  return {
    provider: { ...shown, activeMark: context.markFor(slot), accounts: listed?.list ?? null },
    slot,
    holds: listed?.holds ?? POD_USAGE_NO_HOLDS
  }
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
    context
  )
  const chatgpt = accountProvider(
    'chatgpt',
    'codex',
    wire.codex,
    limits.codex,
    limits.codexTarget,
    limits.inactiveCodexAccounts,
    context
  )
  const gemini = geminiProvider(wire, context)
  return {
    providers: [claude.provider, chatgpt.provider, gemini.provider],
    slots: { claude: claude.slot, chatgpt: chatgpt.slot, gemini: gemini.slot },
    holds: { claude: claude.holds, chatgpt: chatgpt.holds, gemini: gemini.holds },
    unowned: { claude: false, chatgpt: false, gemini: gemini.unowned === true }
  }
}
