// Claude's System default on the host, once a reading of it said no credentials were found: known
// to have no login (the phone can't tell a login is there to switch to, as an API key may be in
// use) for the rest of the connection, in use or not, until a newer reading of it shows a login is
// there (one with numbers, or one failing for a reason only a login that is there can have: a
// lapsed token, a busy endpoint, no plan), or the host names an email for it other than the one it
// named when that reading came (the host keeps naming the email it read a few seconds after the
// login is gone, so that one proves nothing; one named after no email, or another, is a login
// signed in since). Without an email named, the readings alone say. A new stream, keys issued
// again, a read failing for the network or a snapshot that only leaves its reading out change
// nothing. Readings count by their own time, so a late answer's older reading never undoes a newer
// one, and one already counted never counts again.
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

/** What was read of Claude's System default on a connection so far. */
type Seen = {
  /** The newest reading that says whether a login is there says none. */
  none: boolean
  /** The time of the reading that said so last, and of the last that said none. */
  saidAt: number
  noneAt: number
  /** The email the host named there when a reading last said none, or null once it named none
   *  since; undefined where its roster couldn't be read then. */
  emailThen: string | null | undefined
  /** The host named another email there since: someone signed in again. */
  signedInSince: boolean
}

const UNSEEN: Seen = {
  none: false,
  saidAt: -Infinity,
  noneAt: -Infinity,
  emailThen: null,
  signedInSince: false
}

/** What an answer adds to `seen`, and whether it is then known to have no login. */
function step(seen: Seen, wire: PodUsageWire): { seen: Seen; signedOut: boolean } {
  const roster = wire.claude.kind === 'ok' ? wire.claude.value : null
  const email = roster ? podShownEmail(roster.systemDefaultEmail, podKnownIds(roster)) : undefined
  const next = { ...seen }
  let fresh = false
  for (const reading of systemReadings(wire)) {
    const verdict = said(reading)
    const at = reading.updatedAt
    if (verdict === 'none' && at > next.noneAt && at >= next.saidAt) {
      Object.assign(next, { none: true, saidAt: at, noneAt: at })
      fresh = true
    } else if (verdict === 'one' && at > next.saidAt) {
      Object.assign(next, { none: false, saidAt: at })
    }
  }
  if (fresh) {
    // The email beside a reading that just said none may be the one the host still names.
    Object.assign(next, { emailThen: email, signedInSince: false })
  } else if (email === null) {
    next.emailThen = null
  } else if (email !== undefined && next.emailThen !== undefined && email !== next.emailThen) {
    next.signedInSince = true
  }
  return { seen: next, signedOut: next.none && !(next.signedInSince && typeof email === 'string') }
}

export function createPodClaudeSystemSignIn() {
  let connection: unknown = Symbol('none')
  let seen = UNSEEN
  /** What the last answer read said. */
  let signedOut = false

  return {
    /** Reads what an answer (under the rosters in force) says of Claude's System default on the
     *  host, on the connection `generation` names: whether it is known to have no login now. */
    observe(wire: PodUsageWire, generation: unknown): boolean {
      const next = step(generation === connection ? seen : UNSEEN, wire)
      connection = generation
      seen = next.seen
      signedOut = next.signedOut
      return signedOut
    },
    /** Right after a list's answer was taken: what was read on this connection, that answer as it
     *  came (a reading it carries for a login the rosters in force don't show included), doesn't
     *  know it to have no login. */
    allows(wire: PodUsageWire, generation: unknown): boolean {
      const known = generation === connection
      return !(known && signedOut) && !step(known ? seen : UNSEEN, wire).signedOut
    }
  }
}

export type PodClaudeSystemSignIn = ReturnType<typeof createPodClaudeSystemSignIn>

/** What a usage list's answer, already taken on the connection `generation` names, says of the
 *  host's System default: someone is signed in there to switch to (for ChatGPT, a login the host
 *  holds; for Claude, one not known to be missing). */
export function podSystemSignedIn(
  provider: 'claude' | 'chatgpt',
  wire: PodUsageWire,
  claude: PodClaudeSystemSignIn,
  generation: unknown
): boolean {
  if (provider === 'chatgpt') {
    return wire.codex.kind === 'ok' && podCodexSystemSignedIn(wire.codex.value)
  }
  return wire.claude.kind === 'ok' && claude.allows(wire, generation)
}
