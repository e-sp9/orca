// The demo host's Claude logins, for the usage sheet's comparison and switch: a work account in use,
// a personal one read a moment ago, one whose token waits with its last numbers, System default
// not read yet, and one that needs a sign-in on the PC. Made-up names on example domains only. A
// switch takes a moment, moves 使用中 only then (the new login reads 読み込み中… until its numbers
// come), and in `switch-fail` its result never arrives. Each change of the list moves its revision,
// and a switch asked under an earlier one sends nothing, as on a real host. A held list whose read
// failed keeps its revision, so a question asked before it stays.
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodUsageAccount,
  PodUsageProvider,
  PodUsageReadingView,
  PodUsageSnapshot,
  PodUsageState,
  PodUsageWindow
} from '../core/pod-usage-model'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** How long the demo host takes to answer a switch, then to read the new login. */
const DEMO_SWITCH_MS = 1200
const DEMO_READ_MS = 1500

function claudeWindows(now: number, [session, weekly, fable]: readonly number[]): PodUsageWindow[] {
  return [
    {
      id: 'main:five-hour',
      kind: 'five-hour',
      usedPercent: session,
      resetsAt: now + 149 * MINUTE,
      windowMinutes: 300
    },
    {
      id: 'main:weekly',
      kind: 'weekly',
      usedPercent: weekly,
      resetsAt: now + 17 * HOUR + 19 * MINUTE,
      windowMinutes: 10_080
    },
    {
      id: 'main:fable-weekly',
      kind: 'fable-weekly',
      usedPercent: fable,
      resetsAt: now + 17 * HOUR + 19 * MINUTE,
      windowMinutes: 10_080
    }
  ]
}

function read(now: number, numbers: readonly number[], updatedAt: number): PodUsageReadingView {
  return {
    state: 'ready',
    groups: [{ id: 'main', windows: claudeWindows(now, numbers) }],
    issue: null,
    updatedAt,
    resetCredits: null
  }
}

const UNREAD: PodUsageReadingView = {
  state: 'unread',
  groups: [],
  issue: null,
  updatedAt: null,
  resetCredits: null
}

function login(
  key: string,
  name: string,
  detail: string | null,
  reading: PodUsageReadingView,
  extra: Partial<PodUsageAccount> = {}
): PodUsageAccount {
  return { key, kind: 'saved', name, detail, active: false, blocked: null, reading, ...extra }
}

/** The demo's Claude logins at `now`, the work account in use. */
export function demoClaudeLogins(now: number): PodUsageAccount[] {
  return [
    login('demo-claude-work', '会社', 'work@example.com', read(now, [3, 61, 35], now - MINUTE), {
      active: true
    }),
    login(
      'demo-claude-personal',
      'personal@example.jp',
      null,
      read(now, [12, 40, 8], now - 2 * MINUTE)
    ),
    login('demo-claude-side', 'side@example.jp', null, {
      ...read(now, [84, 47, 20], now - 2 * HOUR - 20 * MINUTE),
      state: 'ready',
      issue: 'waiting'
    }),
    login(
      'demo-claude-system',
      'システム既定',
      'cli@example.jp',
      { ...UNREAD, state: 'failed', issue: 'waiting' },
      {
        kind: 'system-default'
      }
    ),
    login('demo-claude-test', '検証用', 'test@example.jp', UNREAD, { blocked: 'needs-sign-in' })
  ]
}

/** Claude's card from its logins: the reading of the one in use, the list in use first. */
export function demoProviderOf(
  base: PodUsageProvider,
  logins: readonly PodUsageAccount[],
  revision = 1
): PodUsageProvider {
  const active = logins.find((each) => each.active) ?? logins[0]
  return {
    ...base,
    ...active.reading,
    activeMark: active.key,
    accounts: {
      switchable: true,
      held: false,
      checkFailed: false,
      revision,
      list: [active, ...logins.filter((each) => each !== active)]
    }
  }
}

/** The usage with Claude's list held and its read failed, at the same revision. */
export function demoHeldClaude(usage: PodUsageSnapshot): PodUsageSnapshot {
  return {
    providers: usage.providers.map((provider) =>
      provider.id === 'claude' && provider.accounts
        ? { ...provider, accounts: { ...provider.accounts, held: true, checkFailed: true } }
        : provider
    )
  }
}

/** The demo host's switch: one at a time, 使用中 moved once the host answered, and the new login's
 *  numbers a moment later. `fail`: the answer never comes. */
export function demoAccountSwitch(deps: {
  now: () => number
  schedule: (run: () => void, ms: number) => void
  state: () => PodUsageState
  emit: (next: Partial<PodUsageState>) => void
  fail: boolean
}): NonNullable<PodChatFacade['switchUsageAccount']> {
  const replaceClaude = (logins: readonly PodUsageAccount[]) => {
    const usage = deps.state().usage
    if (usage) {
      deps.emit({
        usage: {
          providers: usage.providers.map((provider) =>
            provider.id === 'claude'
              ? demoProviderOf(provider, logins, (provider.accounts?.revision ?? 0) + 1)
              : provider
          )
        }
      })
    }
  }
  return (provider, accountKey, revision) => {
    const state = deps.state()
    const accounts = state.usage?.providers.find((each) => each.id === provider)?.accounts
    const logins = accounts?.list
    const target = logins?.find((each) => each.key === accountKey)
    if (state.switching || state.refresh.running) {
      return Promise.resolve({ status: 'failed', reason: 'busy' })
    }
    if (!logins || !target || accounts?.revision !== revision) {
      return Promise.resolve({ status: 'failed', reason: 'gone' })
    }
    if (target.blocked === 'needs-sign-in') {
      return Promise.resolve({ status: 'failed', reason: 'needs-sign-in' })
    }
    deps.emit({ switching: { provider, accountKey } })
    return new Promise((resolve) => {
      deps.schedule(() => {
        if (deps.fail) {
          deps.emit({ switching: null })
          resolve({ status: 'failed', reason: 'unknown-result' })
          return
        }
        const at = deps.now()
        const previous = target.reading
        replaceClaude(
          logins.map((each) =>
            each.key === accountKey
              ? { ...each, active: true, reading: { ...UNREAD, state: 'loading' } }
              : each.active
                ? { ...each, active: false, reading: { ...each.reading, updatedAt: at } }
                : each
          )
        )
        deps.emit({ switching: null })
        resolve({ status: 'ok' })
        deps.schedule(() => {
          const current = deps.state().usage?.providers.find((each) => each.id === 'claude')
          const numbers = previous.groups[0]?.windows.map((window) => window.usedPercent) ?? [
            0, 20, 10
          ]
          replaceClaude(
            (current?.accounts?.list ?? []).map((each) =>
              each.key === accountKey
                ? {
                    ...each,
                    reading: read(
                      deps.now(),
                      numbers.length > 0 ? numbers : [0, 20, 10],
                      deps.now()
                    )
                  }
                : each
            )
          )
        }, DEMO_READ_MS)
      }, DEMO_SWITCH_MS)
    })
  }
}
