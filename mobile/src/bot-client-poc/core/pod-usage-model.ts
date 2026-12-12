// What PodChat shows of the host's AI usage: Claude, ChatGPT and Gemini, each window's share used
// and when it resets. Built by the adapter from the host's accounts snapshot after it checked whose
// login each reading belongs to; nothing here names an account, a plan, a host-side provider or
// a host's own words, so a screen can't show them by mistake.

export type PodUsageProviderId = 'claude' | 'chatgpt' | 'gemini'

/** A window's length: 5時間, 週次, Fable's weekly, or another length the host reported. */
export type PodUsageWindowKind = 'five-hour' | 'weekly' | 'fable-weekly' | 'other'

/**
 * Where a window sits under its provider: `main` for Claude, ChatGPT and a Gemini without
 * breakdown; under Gemini, its own models, the Claude and GPT models it also serves, and any other.
 */
export type PodUsageGroupId = 'main' | 'gemini-models' | 'third-party' | 'other'

export type PodUsageWindow = {
  /** Stable within a provider: `<group>:<kind>` (another length adds its minutes). */
  id: string
  kind: PodUsageWindowKind
  /** 0〜100, as the host measured it. */
  usedPercent: number
  /** epoch ms; null when the host has none (an unused window, or one it can't tell). */
  resetsAt: number | null
  /** The window's length; 0 when the host couldn't tell. */
  windowMinutes: number
}

export type PodUsageGroup = { id: PodUsageGroupId; windows: readonly PodUsageWindow[] }

/** Why a reading failed, in safe words only: the host's own text never reaches the phone's screens. */
export type PodUsageIssue = 'sign-in' | 'no-plan' | 'busy' | 'network' | 'unknown'

export type PodUsageProvider = {
  id: PodUsageProviderId
  /**
   * `ready` may still carry an issue: the last reading stays while the newest one failed.
   * `unread`: the host hasn't read it (not yet, or it is hidden on the desktop).
   */
  state: 'ready' | 'loading' | 'unread' | 'not-set-up' | 'failed'
  groups: readonly PodUsageGroup[]
  issue: PodUsageIssue | null
  /** When the host took this reading (host clock); null before any. */
  updatedAt: number | null
  /** ChatGPT's reset credits, only when at least one is there to use. */
  resetCredits: { available: number; nextExpiresAt: number | null } | null
}

/** Always Claude, ChatGPT, Gemini, in that order. */
export type PodUsageSnapshot = { providers: readonly PodUsageProvider[] }

export type PodUsageState = {
  /**
   * `loading` until the first reading; `unavailable` when the host doesn't give usage to this
   * phone; `unreadable` when its answer couldn't be read. Both of the last keep any older reading.
   */
  status: 'loading' | 'ready' | 'unavailable' | 'unreadable'
  usage: PodUsageSnapshot | null
  /** The host's stream is delivering changes; false shows the last reading as it was. */
  live: boolean
  refresh: {
    running: boolean
    /** Time on the phone when another request may be sent. */
    availableAt: number | null
    lastResult: 'ok' | 'failed' | null
  }
}

export type PodUsageRefreshOutcome =
  | { status: 'ok' }
  | {
      status: 'failed'
      reason:
        | 'offline'
        | 'connection-changed'
        | 'timeout'
        | 'refused'
        | 'unsupported'
        | 'unreadable'
        | 'cooldown'
    }

export const POD_USAGE_PROVIDERS: readonly PodUsageProviderId[] = ['claude', 'chatgpt', 'gemini']

export const POD_USAGE_EMPTY_STATE: PodUsageState = {
  status: 'loading',
  usage: null,
  live: false,
  refresh: { running: false, availableAt: null, lastResult: null }
}
