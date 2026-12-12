// What PodChat shows of the host's AI usage: Claude, ChatGPT and Gemini, each window's share used
// and when it resets. Built by the adapter from the host's accounts snapshot after it checked whose
// login each reading belongs to. Where a provider has more than one login to pick, the usage sheet
// also gets each login's name as the host shows it (its given name, else its email) and an opaque
// key for a switch; never a host id, a plan, a host-side provider or a host's own words. Names stay
// in memory for the sheet only: the list's header, logs and the phone's storage never get them.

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

/**
 * Why a reading failed, in safe words only: the host's own text never reaches the phone's screens.
 * `waiting`: an idle login's token lapsed; the login itself is fine and its CLI renews it on its
 * next run, so it is no sign-in to do (and can still be switched to).
 */
export type PodUsageIssue = 'sign-in' | 'waiting' | 'no-plan' | 'busy' | 'network' | 'unknown'

/** One login's reading. */
export type PodUsageReadingView = {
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

/** A login the usage sheet compares and may switch to. */
export type PodUsageAccount = {
  /** Opaque, issued by the adapter for this connection; never the host's id. */
  key: string
  kind: 'saved' | 'system-default'
  /** The first line: the host's name for it, else its email (システム既定 for System default). */
  name: string
  /** The second line: the email under a name, System default's email, or what tells two logins
   *  of one email apart. Null when there is none. */
  detail: string | null
  /** The host uses this login now. */
  active: boolean
  /** Why it can't be picked: it needs a sign-in on the PC first, it is the same login as another
   *  row (a saved Claude account that runs on System default's login), or nothing on the screen
   *  tells it from another row (same name, same second line) until the PC names one apart. */
  blocked: 'needs-sign-in' | 'shared' | 'same-name' | null
  reading: PodUsageReadingView
}

export type PodUsageAccountList = {
  /** This phone may switch here (the host's own logins, on a host that takes a phone's switch). */
  switchable: boolean
  /** The host's list is being read again (since the stream opened, after a frame PodChat couldn't
   *  take, or one it couldn't place in order): nothing is switched here until it is. */
  held: boolean
  /** While held: the read that would settle it failed and nothing reads it again on its own;
   *  今すぐ更新 (or opening the sheet again) reads it. */
  checkFailed: boolean
  /** Moves whenever who is listed, who is in use, their names or whether one can be picked change
   *  (and whenever the host's list can't be trusted for a while); never comes back to an earlier
   *  number. A question asked under one revision is withdrawn under the next, and a switch names
   *  the revision it was asked under, so it is never sent on ground that changed. */
  revision: number
  /** The one in use first. */
  list: readonly PodUsageAccount[]
}

/** A provider's reading is the one of its login in use. */
export type PodUsageProvider = PodUsageReadingView & {
  id: PodUsageProviderId
  /** Changes whenever the login in use changes, so what was seen of one login never hides another
   *  login's warning. Opaque; absent where unknown. */
  activeMark?: string | null
  /** Each login to compare and pick, only where there are two or more. */
  accounts?: PodUsageAccountList | null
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
  /** The host's stream is delivering changes; false shows the last reading as it was. (A list
   *  can still be held while the stream delivers.) */
  live: boolean
  refresh: {
    running: boolean
    /** Time on the phone when another request may be sent. */
    availableAt: number | null
    lastResult: 'ok' | 'failed' | null
  }
  /** The one switch on its way (one at a time across providers); null when none. */
  switching: { provider: PodUsageProviderId; accountKey: string } | null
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
        | 'busy'
    }

export type PodUsageSwitchOutcome =
  | { status: 'ok' }
  | {
      status: 'failed'
      reason:
        | 'offline'
        | 'busy'
        | 'gone'
        | 'needs-sign-in'
        | 'refused'
        | 'unsupported'
        | 'unknown-result'
    }

export const POD_USAGE_PROVIDERS: readonly PodUsageProviderId[] = ['claude', 'chatgpt', 'gemini']

export const POD_USAGE_EMPTY_STATE: PodUsageState = {
  status: 'loading',
  usage: null,
  live: false,
  refresh: { running: false, availableAt: null, lastResult: null },
  switching: null
}
