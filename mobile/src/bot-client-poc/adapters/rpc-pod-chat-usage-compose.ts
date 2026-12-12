// The readings of a snapshot, a list's answer or a switch's read under the rosters in force: each
// provider's roster replaced by the one in force, and only the readings of a login whose sign-in
// (email, organisation, provider and workspace ids, runtime) is the same in the answer's own roster
// as in the roster in force kept. A late answer never puts a previous sign-in's numbers under the
// login now there, nor a reading of another runtime target under this one.
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../src/shared/agent-accounts/host-system-default-usage'
import { podSavedIdentity, podSystemIdentity } from './rpc-pod-chat-usage-labels'
import type {
  PodUsageAntigravityRoster,
  PodUsageInactive,
  PodUsageReading,
  PodUsageRoster,
  PodUsageTarget,
  PodUsageWire,
  PodWirePart
} from './rpc-pod-chat-usage-wire'

export type PodUsageHostParts = {
  roster: PodWirePart<PodUsageRoster>
  target: PodWirePart<PodUsageTarget>
}
export type PodUsageGeminiParts = {
  accounts: PodWirePart<PodUsageAntigravityRoster>
  target: PodWirePart<PodUsageTarget>
}

export type PodUsageRosterParts = {
  claude: PodUsageHostParts
  chatgpt: PodUsageHostParts
  gemini: PodUsageGeminiParts
}

export function podRosterPartsOf(wire: PodUsageWire): PodUsageRosterParts {
  const limits = wire.rateLimits
  return {
    claude: { roster: wire.claude, target: limits.claudeTarget },
    chatgpt: { roster: wire.codex, target: limits.codexTarget },
    gemini: { accounts: limits.antigravityAccounts, target: limits.antigravityTarget }
  }
}

const runtimeOf = (account: PodUsageRoster['accounts'][number]) =>
  account.managedHomeRuntime ?? account.managedAuthRuntime ?? 'host'

/** Who is signed in to a login of a roster (a saved account's id, or null for System default), as
 *  text; null when the roster doesn't list it. */
function signedIn(
  provider: 'claude' | 'codex',
  roster: PodUsageRoster,
  accountId: string | null
): string | null {
  if (accountId === null) {
    return JSON.stringify(['system', podSystemIdentity(provider, roster)])
  }
  const account = roster.accounts.find((each) => each.id === accountId)
  return account
    ? JSON.stringify([
        podSavedIdentity(provider, account, roster),
        runtimeOf(account),
        account.wslDistro ?? null
      ])
    : null
}

/** The login a reading names by its stamp, else `fallback`. */
function stampOf(reading: PodUsageReading | null | undefined, fallback: string | null) {
  const metadata = reading?.usageMetadata
  const stamp =
    metadata?.readingAccount ?? metadata?.attemptedAccount ?? metadata?.authFailureAccount
  return stamp ? stamp.accountId : fallback
}

const ABSENT = { kind: 'absent' } as const
const NO_ENTRIES: PodWirePart<PodUsageInactive> = { kind: 'ok', value: [] }

/** Claude's or ChatGPT's readings of an answer, kept only for the logins signed in as they are in
 *  the roster in force. */
function hostReadings(
  provider: 'claude' | 'codex',
  from: PodUsageHostParts,
  to: PodUsageHostParts,
  active: PodWirePart<PodUsageReading>,
  inactive: PodWirePart<PodUsageInactive>
): { active: PodWirePart<PodUsageReading>; inactive: PodWirePart<PodUsageInactive> } {
  if (JSON.stringify(from) === JSON.stringify(to)) {
    return { active, inactive }
  }
  if (
    from.roster.kind !== 'ok' ||
    to.roster.kind !== 'ok' ||
    JSON.stringify(from.target) !== JSON.stringify(to.target)
  ) {
    return { active: ABSENT, inactive: NO_ENTRIES }
  }
  const own = from.roster.value
  const now = to.roster.value
  const same = (id: string | null) => {
    const before = signedIn(provider, own, id)
    return before !== null && before === signedIn(provider, now, id)
  }
  const selection = own.activeAccountIdsByRuntime
    ? own.activeAccountIdsByRuntime.host
    : own.activeAccountId
  const systemId = HOST_SYSTEM_DEFAULT_USAGE_IDS[provider]
  return {
    active: active.kind === 'ok' && !same(stampOf(active.value, selection)) ? ABSENT : active,
    inactive:
      inactive.kind === 'ok'
        ? {
            kind: 'ok',
            value: inactive.value.filter((entry) =>
              same(stampOf(entry.rateLimits, entry.accountId === systemId ? null : entry.accountId))
            )
          }
        : inactive
  }
}

const emailOf = (entry: { email?: string | null } | undefined) =>
  entry?.email?.trim().toLowerCase() ?? null

/** The snapshot with each provider's roster replaced by the one in force, keeping only the
 *  readings of logins signed in as they are there. Gemini's saved logins keep the snapshot's own
 *  readings of them. */
export function podComposeUsage(wire: PodUsageWire, parts: PodUsageRosterParts): PodUsageWire {
  const own = podRosterPartsOf(wire)
  const limits = wire.rateLimits
  const claude = hostReadings(
    'claude',
    own.claude,
    parts.claude,
    limits.claude,
    limits.inactiveClaudeAccounts
  )
  const codex = hostReadings(
    'codex',
    own.chatgpt,
    parts.chatgpt,
    limits.codex,
    limits.inactiveCodexAccounts
  )
  const listed = parts.gemini.accounts
  const incoming = own.gemini.accounts.kind === 'ok' ? own.gemini.accounts.value : []
  const sameTarget = JSON.stringify(own.gemini.target) === JSON.stringify(parts.gemini.target)
  const inForce = listed.kind === 'ok' ? listed.value : []
  // A Google login's reading counts where both rosters name it under the same email.
  const sameLogin = (id: string) => {
    const before = incoming.find((entry) => entry.accountId === id)
    const after = inForce.find((entry) => entry.accountId === id)
    return (
      sameTarget &&
      before !== undefined &&
      after !== undefined &&
      emailOf(before) === emailOf(after)
    )
  }
  const readings = new Map(
    incoming.flatMap((entry) =>
      sameLogin(entry.accountId) ? [[entry.accountId, entry.rateLimits ?? null] as const] : []
    )
  )
  const antigravity = limits.antigravity
  const stamp = antigravity.kind === 'ok' ? antigravity.value.usageMetadata?.account?.id : undefined
  const mainKept =
    sameTarget &&
    (typeof stamp !== 'string' ||
      !incoming.some((entry) => entry.accountId === stamp) ||
      sameLogin(stamp))
  return {
    claude: parts.claude.roster,
    codex: parts.chatgpt.roster,
    rateLimits: {
      ...limits,
      claude: claude.active,
      codex: codex.active,
      inactiveClaudeAccounts: claude.inactive,
      inactiveCodexAccounts: codex.inactive,
      antigravity: mainKept ? antigravity : ABSENT,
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
