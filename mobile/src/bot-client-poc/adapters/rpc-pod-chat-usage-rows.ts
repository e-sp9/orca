// The rows PodChat's usage sheet draws, from the host's readings once read: each window in its
// place (5時間, 週次, Fable; Gemini's own models apart from the Claude and GPT ones it serves), the
// host's state in PodChat's words, and the failure kinds in six safe words.
import type {
  PodUsageGroup,
  PodUsageGroupId,
  PodUsageIssue,
  PodUsageProvider,
  PodUsageProviderId,
  PodUsageWindow,
  PodUsageWindowKind
} from '../core/pod-usage-model'
import type {
  PodUsageBucketWire,
  PodUsageReading,
  PodUsageWindowWire
} from './rpc-pod-chat-usage-wire'

const SIGN_IN_FAILURES = new Set([
  'missing-credentials',
  'refreshable-credentials-without-token',
  'keychain-unavailable',
  'missing-scope'
])

/**
 * The host's failure kind in PodChat's six words; anything else (or a newer kind) is `unknown`.
 * Only an idle login's lapsed token waits (as the host's own status words it): Claude's
 * `stale-token`, which Claude renews on its next run, and Codex's `delegated-refresh-required`,
 * which Codex renews on its next run there. Codex's `stale-token` is a login only signing in again
 * fixes, so it needs a sign-in.
 */
export function podUsageIssueOf(failureKind: string | undefined, provider: string): PodUsageIssue {
  if (failureKind === undefined) {
    return 'unknown'
  }
  if (
    SIGN_IN_FAILURES.has(failureKind) ||
    (provider === 'codex' && failureKind === 'stale-token')
  ) {
    return 'sign-in'
  }
  if (
    (provider === 'claude' && failureKind === 'stale-token') ||
    (provider === 'codex' && failureKind === 'delegated-refresh-required')
  ) {
    return 'waiting'
  }
  if (failureKind === 'no-subscription') {
    return 'no-plan'
  }
  if (failureKind === 'rate-limited' || failureKind === 'deferred-by-live-session') {
    return 'busy'
  }
  if (failureKind === 'network' || failureKind === 'server') {
    return 'network'
  }
  return 'unknown'
}

/** Whose login a reading is, as the whole tuple (never a short hash two logins could share); it
 *  stays in the adapter's memory and only an opaque mark issued for it reaches the screens. */
export function slotOf(parts: readonly unknown[]): string {
  return JSON.stringify(parts)
}

export function windowOf(
  group: PodUsageGroupId,
  kind: PodUsageWindowKind,
  window: PodUsageWindowWire
): PodUsageWindow {
  return {
    id: kind === 'other' ? `${group}:other-${window.windowMinutes}` : `${group}:${kind}`,
    kind,
    usedPercent: window.usedPercent,
    resetsAt: window.resetsAt,
    windowMinutes: window.windowMinutes
  }
}

export function mainGroup(
  windows: readonly [PodUsageWindowKind, PodUsageWindowWire | null | undefined][]
): PodUsageGroup[] {
  const rows = windows.flatMap(([kind, window]) => (window ? [windowOf('main', kind, window)] : []))
  return rows.length > 0 ? [{ id: 'main', windows: rows }] : []
}

/** Claude's 5時間, 週次 and Fable windows; ChatGPT's 5時間 and 週次. */
export function hostGroups(id: 'claude' | 'chatgpt', reading: PodUsageReading): PodUsageGroup[] {
  return id === 'claude'
    ? mainGroup([
        ['five-hour', reading.session],
        ['weekly', reading.weekly],
        ['fable-weekly', reading.fableWeekly]
      ])
    : mainGroup([
        ['five-hour', reading.session],
        ['weekly', reading.weekly]
      ])
}

const KIND_ORDER: Record<PodUsageWindowKind, number> = {
  'five-hour': 0,
  weekly: 1,
  'fable-weekly': 2,
  other: 3
}
const GROUP_ORDER: readonly PodUsageGroupId[] = ['gemini-models', 'third-party', 'other']
const BUCKET_IDS: Record<string, [PodUsageGroupId, PodUsageWindowKind]> = {
  'gemini-5h': ['gemini-models', 'five-hour'],
  'gemini-weekly': ['gemini-models', 'weekly'],
  '3p-5h': ['third-party', 'five-hour'],
  '3p-weekly': ['third-party', 'weekly']
}

/** A bucket's row by its stable id, or (an older host without ids) its group and length. */
function bucketPlace(bucket: PodUsageBucketWire): [PodUsageGroupId, PodUsageWindowKind] {
  if (bucket.id !== undefined) {
    return Object.hasOwn(BUCKET_IDS, bucket.id) ? BUCKET_IDS[bucket.id] : ['other', 'other']
  }
  const kind: PodUsageWindowKind | null =
    bucket.windowMinutes === 300 ? 'five-hour' : bucket.windowMinutes === 10_080 ? 'weekly' : null
  const gemini = /gemini/i.test(bucket.group ?? '')
  const thirdParty = /claude|gpt/i.test(bucket.group ?? '')
  if (kind === null || gemini === thirdParty) {
    return ['other', 'other']
  }
  return [gemini ? 'gemini-models' : 'third-party', kind]
}

/** Gemini's breakdown, each group's 5時間 before its 週次 whatever order the host sent them in. Two
 *  buckets for the same row keep the one used most, so a limit is never hidden behind its twin. */
export function bucketGroups(buckets: readonly PodUsageBucketWire[]): PodUsageGroup[] {
  const rows = new Map<PodUsageGroupId, Map<string, PodUsageWindow>>()
  for (const bucket of buckets) {
    const [group, kind] = bucketPlace(bucket)
    const window = windowOf(group, kind, bucket)
    const groupRows = rows.get(group) ?? new Map<string, PodUsageWindow>()
    const twin = groupRows.get(window.id)
    if (!twin || twin.usedPercent < window.usedPercent) {
      groupRows.set(window.id, window)
    }
    rows.set(group, groupRows)
  }
  return GROUP_ORDER.flatMap((group) => {
    const windows = [...(rows.get(group)?.values() ?? [])].sort(
      (left, right) =>
        KIND_ORDER[left.kind] - KIND_ORDER[right.kind] || left.windowMinutes - right.windowMinutes
    )
    return windows.length > 0 ? [{ id: group, windows }] : []
  })
}

const FAILED_READING = 'failed'

export function blank(id: PodUsageProviderId, state: PodUsageProvider['state']): PodUsageProvider {
  return {
    id,
    state,
    groups: [],
    issue: state === FAILED_READING ? 'unknown' : null,
    updatedAt: null,
    resetCredits: null
  }
}

/** A reading with no window: read fine with nothing to show, on its way, never read (hidden on
 *  the desktop, or not yet), failed, or no login to read with. */
const NO_WINDOW_STATE: Record<PodUsageReading['status'], PodUsageProvider['state']> = {
  ok: 'ready',
  fetching: 'loading',
  idle: 'unread',
  error: FAILED_READING,
  unavailable: 'not-set-up'
}

/** A reading as rows; the host's state decides between its rows, loading, a failure or 未設定. */
export function providerOf(
  id: PodUsageProviderId,
  reading: PodUsageReading,
  groups: readonly PodUsageGroup[]
): PodUsageProvider {
  const updatedAt = reading.updatedAt > 0 ? reading.updatedAt : null
  const issue =
    reading.status === 'error'
      ? podUsageIssueOf(reading.usageMetadata?.failureKind, reading.provider)
      : null
  const credits = reading.rateLimitResetCredits
  const resetCredits =
    id === 'chatgpt' && credits && credits.availableCount >= 1
      ? { available: credits.availableCount, nextExpiresAt: credits.nextExpiresAt ?? null }
      : null
  if (groups.length > 0) {
    return { id, state: 'ready', groups, issue, updatedAt, resetCredits }
  }
  const state = NO_WINDOW_STATE[reading.status]
  return { id, state, groups: [], issue, updatedAt, resetCredits: null }
}

/** A reading without any owner's stamp (an older host's), else null. */
export function unstamped(reading: PodUsageReading | null | undefined): PodUsageReading | null {
  const metadata = reading?.usageMetadata
  return metadata?.invalidAttribution ||
    metadata?.readingAccount ||
    metadata?.attemptedAccount ||
    metadata?.authFailureAccount
    ? null
    : (reading ?? null)
}

export function hasWindows(reading: PodUsageReading): boolean {
  return Boolean(reading.session || reading.weekly || (reading.buckets?.length ?? 0) > 0)
}
