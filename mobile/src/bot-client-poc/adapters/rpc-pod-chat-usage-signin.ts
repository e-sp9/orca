// Claude's System default on the host, once a reading of it said no credentials were found: known
// to have no login (the phone can't tell a login is there to switch to, as an API key may be in
// use) for the rest of the connection, in use or not, until the host names an email for it or a
// reading of it shows a login is there (one with numbers, or one failing for a reason only a login
// that is there can have: a lapsed token, a busy endpoint, no plan). A new stream, keys issued
// again, a read failing for the network or a snapshot that only leaves its reading out change
// nothing. Readings count by their own time, so a late answer's older reading never undoes a newer
// one.
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../src/shared/agent-accounts/host-system-default-usage'
import { podCodexSystemSignedIn, podKnownIds, podShownEmail } from './rpc-pod-chat-usage-labels'
import { hasWindows } from './rpc-pod-chat-usage-rows'
import type { PodUsageReading, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** Failures only a login that is there can have. */
const SIGNED_IN_FAILURES = new Set([
  'stale-token',
  'rate-limited',
  'no-subscription',
  'missing-scope',
  'refreshable-credentials-without-token',
  'deferred-by-live-session',
  'delegated-refresh-required'
])

/** What a reading says of whether a login is there: none, one, or nothing either way. */
function said(reading: PodUsageReading): 'none' | 'one' | null {
  const kind = reading.usageMetadata?.failureKind
  if (
    (reading.status === 'unavailable' || reading.status === 'error') &&
    kind === 'missing-credentials'
  ) {
    return 'none'
  }
  if ((reading.status === 'ok' && hasWindows(reading)) || (kind && SIGNED_IN_FAILURES.has(kind))) {
    return 'one'
  }
  return null
}

/** The readings of Claude's System default on the host in an answer: its own slot's where its stamp
 *  names it (or names nobody while System default is in use there), and its cached one. */
function systemReadings(wire: PodUsageWire): PodUsageReading[] {
  const limits = wire.rateLimits
  const roster = wire.claude.kind === 'ok' ? wire.claude.value : null
  const hostTarget =
    limits.claudeTarget.kind !== 'ok' || limits.claudeTarget.value.runtime === 'host'
  const ofSystem = (reading: PodUsageReading | null | undefined, unstampedIsSystem: boolean) => {
    if (!reading || reading.provider !== 'claude' || reading.usageMetadata?.invalidAttribution) {
      return false
    }
    const metadata = reading.usageMetadata
    const stamp =
      metadata?.readingAccount ?? metadata?.attemptedAccount ?? metadata?.authFailureAccount
    return stamp ? stamp.accountId === null && stamp.runtime === 'host' : unstampedIsSystem
  }
  const selection = roster?.activeAccountIdsByRuntime
    ? roster.activeAccountIdsByRuntime.host
    : roster?.activeAccountId
  const own = limits.claude.kind === 'ok' ? limits.claude.value : null
  const cached =
    limits.inactiveClaudeAccounts.kind === 'ok'
      ? limits.inactiveClaudeAccounts.value.find(
          (entry) => entry.accountId === HOST_SYSTEM_DEFAULT_USAGE_IDS.claude
        )?.rateLimits
      : null
  return [
    ...(ofSystem(own, hostTarget && selection === null) && own ? [own] : []),
    ...(ofSystem(cached, true) && cached ? [cached] : [])
  ]
}

export function createPodClaudeSystemSignIn() {
  let connection: unknown = Symbol('none')
  let signedOut = false
  /** The time of the reading that said so last. */
  let saidAt = -Infinity

  return {
    /** Reads what an answer (under the rosters in force) says of Claude's System default on the
     *  host, on the connection `generation` names: whether it is known to have no login now. */
    observe(wire: PodUsageWire, generation: unknown): boolean {
      if (generation !== connection) {
        connection = generation
        signedOut = false
        saidAt = -Infinity
      }
      const roster = wire.claude.kind === 'ok' ? wire.claude.value : null
      if (roster && podShownEmail(roster.systemDefaultEmail, podKnownIds(roster)) !== null) {
        signedOut = false
        saidAt = -Infinity
        return signedOut
      }
      for (const reading of systemReadings(wire)) {
        const verdict = said(reading)
        if (verdict === 'none' && reading.updatedAt >= saidAt) {
          signedOut = true
          saidAt = reading.updatedAt
        } else if (verdict === 'one' && reading.updatedAt > saidAt) {
          signedOut = false
          saidAt = reading.updatedAt
        }
      }
      return signedOut
    }
  }
}

/** What one usage list says on its own of the host's System default: someone is signed in there
 *  to switch to (for ChatGPT, a login the host holds; for Claude, one not known to be missing). */
export function podSystemSignedIn(provider: 'claude' | 'chatgpt', wire: PodUsageWire): boolean {
  if (provider === 'chatgpt') {
    return wire.codex.kind === 'ok' && podCodexSystemSignedIn(wire.codex.value)
  }
  return wire.claude.kind === 'ok' && !createPodClaudeSystemSignIn().observe(wire, null)
}
