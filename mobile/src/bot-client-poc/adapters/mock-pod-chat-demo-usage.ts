// The demo host's AI usage: made-up numbers in a few situations (calm, little left, a limit hit,
// a failed provider, nothing set up, an old reading, several Claude logins to compare and switch,
// one whose switch never answers, one whose list couldn't be read again until 今すぐ更新, and one
// whose list goes that way a while after the sheet opens, so a question can be asked first), all
// relative to the moment it is asked, so a screenshot reads the same whenever it is taken. No real
// account or plan is in here.
import type { PodChatFacade } from '../core/pod-chat-facade'
import {
  demoAccountSwitch,
  demoClaudeLogins,
  demoHeldClaude,
  demoProviderOf
} from './mock-pod-chat-demo-accounts'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageGroup,
  type PodUsageProvider,
  type PodUsageSnapshot,
  type PodUsageState,
  type PodUsageWindow
} from '../core/pod-usage-model'

export const POD_DEMO_USAGE_SCENARIOS = [
  'normal',
  'tight',
  'limit',
  'partial',
  'empty',
  'stale',
  'loading',
  'unreadable',
  'refresh-fail',
  'multi',
  'switch-fail',
  'held-fail',
  'held-later',
  'none'
] as const

export type PodDemoUsageScenario = (typeof POD_DEMO_USAGE_SCENARIOS)[number]

/** The scenario a link or the preview's query names; the calm one when it names none it knows. */
export function podDemoUsageScenario(
  value: string | string[] | null | undefined
): PodDemoUsageScenario {
  const named = Array.isArray(value) ? value[0] : value
  return POD_DEMO_USAGE_SCENARIOS.find((each) => each === named) ?? 'normal'
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** The demo's 今すぐ更新 takes this long, then pauses as the host's does. */
const DEMO_REFRESH_MS = 800
const DEMO_COOLDOWN_MS = 30_000
/** `held-later`: this long after the sheet opens, Claude's list is held and its read failed. */
const DEMO_HOLD_LATER_MS = 30_000

function window(
  group: PodUsageGroup['id'],
  kind: PodUsageWindow['kind'],
  usedPercent: number,
  resetsAt: number | null
): PodUsageWindow {
  const windowMinutes = kind === 'five-hour' ? 300 : 10_080
  return { id: `${group}:${kind}`, kind, usedPercent, resetsAt, windowMinutes }
}

function ready(
  id: PodUsageProvider['id'],
  groups: PodUsageGroup[],
  updatedAt: number,
  extra: Partial<PodUsageProvider> = {}
): PodUsageProvider {
  return { id, state: 'ready', groups, issue: null, updatedAt, resetCredits: null, ...extra }
}

function notSetUp(id: PodUsageProvider['id']): PodUsageProvider {
  return { id, state: 'not-set-up', groups: [], issue: null, updatedAt: null, resetCredits: null }
}

type Numbers = {
  claude: [number, number, number]
  chatgpt: [number | null, number]
  gemini: [number, number]
  thirdParty: [number, number]
}

const NUMBERS: Record<'normal' | 'tight' | 'limit', Numbers> = {
  normal: { claude: [3, 61, 35], chatgpt: [null, 60], gemini: [6, 51], thirdParty: [0, 50] },
  tight: { claude: [86, 61, 35], chatgpt: [42, 60], gemini: [6, 51], thirdParty: [12, 82] },
  limit: { claude: [100, 74, 100], chatgpt: [23, 60], gemini: [6, 51], thirdParty: [100, 50] }
}

function snapshotOf(numbers: Numbers, now: number, updatedAt: number): PodUsageProvider[] {
  const [session, weekly, fable] = numbers.claude
  const [chatSession, chatWeekly] = numbers.chatgpt
  const claude = ready(
    'claude',
    [
      {
        id: 'main',
        windows: [
          window('main', 'five-hour', session, now + (session >= 100 ? 80 : 149) * MINUTE),
          window('main', 'weekly', weekly, now + 17 * HOUR + 19 * MINUTE),
          window(
            'main',
            'fable-weekly',
            fable,
            now + (fable >= 100 ? 2 * DAY : 17 * HOUR + 19 * MINUTE)
          )
        ]
      }
    ],
    updatedAt
  )
  const chatgpt = ready(
    'chatgpt',
    [
      {
        id: 'main',
        windows: [
          ...(chatSession === null
            ? []
            : [window('main', 'five-hour', chatSession, now + 3 * HOUR + 41 * MINUTE)]),
          window('main', 'weekly', chatWeekly, now + 4 * DAY + 5 * HOUR)
        ]
      }
    ],
    updatedAt,
    session >= 100 ? { resetCredits: { available: 2, nextExpiresAt: now + 8 * DAY } } : {}
  )
  const [geminiSession, geminiWeekly] = numbers.gemini
  const [sideSession, sideWeekly] = numbers.thirdParty
  const gemini = ready(
    'gemini',
    [
      {
        id: 'gemini-models',
        windows: [
          window('gemini-models', 'five-hour', geminiSession, now + 3 * HOUR + 12 * MINUTE),
          window('gemini-models', 'weekly', geminiWeekly, now + 2 * DAY + 6 * HOUR)
        ]
      },
      {
        id: 'third-party',
        windows: [
          window(
            'third-party',
            'five-hour',
            sideSession,
            sideSession > 0 ? now + 2 * HOUR + 5 * MINUTE : null
          ),
          window('third-party', 'weekly', sideWeekly, now + 7 * DAY + 15 * HOUR)
        ]
      }
    ],
    updatedAt
  )
  return [claude, chatgpt, gemini]
}

/** What the demo host reports for a scenario, at `now`. */
export function demoPodUsage(scenario: PodDemoUsageScenario, now: number): PodUsageSnapshot | null {
  switch (scenario) {
    case 'loading':
    case 'unreadable':
    case 'none':
      return null
    case 'empty':
      return { providers: [notSetUp('claude'), notSetUp('chatgpt'), notSetUp('gemini')] }
    case 'tight':
    case 'limit':
      return { providers: snapshotOf(NUMBERS[scenario], now, now - MINUTE) }
    case 'partial': {
      const [claude] = snapshotOf(NUMBERS.normal, now, now - 2 * MINUTE)
      const chatgpt = ready(
        'chatgpt',
        [{ id: 'main', windows: [window('main', 'weekly', 64, now + 4 * DAY + 5 * HOUR)] }],
        now - 3 * HOUR,
        { issue: 'sign-in' }
      )
      const gemini = ready(
        'gemini',
        [
          {
            id: 'main',
            windows: [
              window('main', 'five-hour', 12, now + 4 * HOUR),
              window('main', 'weekly', 40, now + 3 * DAY)
            ]
          }
        ],
        now - 2 * MINUTE
      )
      return { providers: [claude, chatgpt, gemini] }
    }
    case 'stale': {
      const providers = snapshotOf(NUMBERS.normal, now, now - 3 * HOUR)
      const [claude, ...rest] = providers
      const [main] = claude.groups
      const passed = { ...main.windows[0], usedPercent: 92, resetsAt: now - 10 * MINUTE }
      return {
        providers: [
          { ...claude, groups: [{ ...main, windows: [passed, ...main.windows.slice(1)] }] },
          ...rest
        ]
      }
    }
    case 'normal':
    case 'refresh-fail':
      return { providers: snapshotOf(NUMBERS.normal, now, now - MINUTE) }
    case 'multi':
    case 'switch-fail':
    case 'held-fail':
    case 'held-later': {
      const [claude, ...rest] = snapshotOf(NUMBERS.normal, now, now - MINUTE)
      const usage = { providers: [demoProviderOf(claude, demoClaudeLogins(now)), ...rest] }
      return scenario === 'held-fail' ? demoHeldClaude(usage) : usage
    }
  }
}

/** The demo host's usage members; none for `none`, an older host that tells no usage. */
export function demoUsageFacade(
  scenario: PodDemoUsageScenario,
  now: () => number,
  schedule: (run: () => void, ms: number) => void
): Pick<
  PodChatFacade,
  'subscribeUsage' | 'refreshUsage' | 'switchUsageAccount' | 'readStaleUsage'
> {
  if (scenario === 'none') {
    return {}
  }
  const listeners = new Set<(state: PodUsageState) => void>()
  const usage = demoPodUsage(scenario, now())
  let state: PodUsageState =
    scenario === 'loading'
      ? POD_USAGE_EMPTY_STATE
      : scenario === 'unreadable'
        ? { ...POD_USAGE_EMPTY_STATE, status: 'unreadable' }
        : { ...POD_USAGE_EMPTY_STATE, status: 'ready', usage, live: true }
  const emit = (next: Partial<PodUsageState>) => {
    state = { ...state, ...next }
    listeners.forEach((listener) => listener(state))
  }
  const logins = ['multi', 'switch-fail', 'held-fail', 'held-later'].includes(scenario)
  let holdLater = scenario === 'held-later'
  return {
    ...(logins
      ? {
          switchUsageAccount: demoAccountSwitch({
            now,
            schedule,
            state: () => state,
            emit,
            fail: scenario === 'switch-fail'
          }),
          readStaleUsage: () => {
            if (holdLater) {
              holdLater = false
              schedule(
                () => state.usage && emit({ usage: demoHeldClaude(state.usage) }),
                DEMO_HOLD_LATER_MS
              )
            }
          }
        }
      : {}),
    subscribeUsage(listener) {
      listeners.add(listener)
      listener(state)
      return () => {
        listeners.delete(listener)
      }
    },
    refreshUsage() {
      if (state.switching) {
        return Promise.resolve({ status: 'failed', reason: 'busy' })
      }
      if (state.refresh.running || (state.refresh.availableAt ?? 0) > now()) {
        return Promise.resolve({ status: 'failed', reason: 'cooldown' })
      }
      emit({ refresh: { ...state.refresh, running: true, availableAt: null } })
      return new Promise((resolve) => {
        schedule(() => {
          const failed = scenario === 'refresh-fail'
          const at = now()
          const lastResult = failed ? 'failed' : 'ok'
          emit({
            ...(failed || !state.usage
              ? {}
              : {
                  usage: {
                    // Read again: a held list is settled.
                    providers: state.usage.providers.map((provider) => ({
                      ...provider,
                      updatedAt: provider.updatedAt === null ? null : at,
                      accounts: provider.accounts && {
                        ...provider.accounts,
                        held: false,
                        checkFailed: false
                      }
                    }))
                  }
                }),
            refresh: { running: false, availableAt: at + DEMO_COOLDOWN_MS, lastResult }
          })
          schedule(
            () => emit({ refresh: { running: false, availableAt: null, lastResult } }),
            DEMO_COOLDOWN_MS
          )
          resolve(failed ? { status: 'failed', reason: 'timeout' } : { status: 'ok' })
        }, DEMO_REFRESH_MS)
      })
    }
  }
}
