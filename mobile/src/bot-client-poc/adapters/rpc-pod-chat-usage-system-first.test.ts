// A switch to Claude's or ChatGPT's System default, which the host saves without asking whether
// anyone is signed in there: the plain usage list is read right before it is sent, and only where
// that read came on the same connection and stream, itself names someone signed in there, and the
// sheet it moved still allows the switch, is the switch sent. Whatever the sheet showed before
// (System default signed in, by the host's last word), a read that finds nobody there, someone
// else, fails, or comes too late sends nothing. A switch to a saved account, which the host checks
// itself, is sent at once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MINUTE,
  hostUsageSnapshot,
  usageHarness,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'

const NOW = Date.UTC(2026, 11, 13, 12, 30)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const host = (accountId: string | null) => ({ accountId, runtime: 'host', wslDistro: null })
const SYSTEM = 'システム既定'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** ChatGPT's second saved account, so its list stays with System default gone. */
const secondCodex = (value: HostUsageSnapshot) => {
  value.codex.accounts.push({
    ...value.codex.accounts[0],
    id: 'acct-codex-b',
    email: 'second@example.test'
  })
}

/** ChatGPT's System default signed in as `email`, or (null) signed out; in use or not. */
const codexSystem =
  (email: string | null, inUse = false) =>
  (value: HostUsageSnapshot) => {
    Object.assign(value.codex, {
      systemDefault:
        email === null
          ? { hasAuth: false, authKind: 'none' }
          : { hasAuth: true, authKind: 'oauth', email },
      activeAccountId: inUse ? null : 'acct-codex-a',
      activeAccountIdsByRuntime: { host: inUse ? null : 'acct-codex-a', wsl: {} }
    })
    Object.assign(value.rateLimits.codex, {
      usageMetadata: { readingAccount: host(inUse ? null : 'acct-codex-a') }
    })
  }

/** Claude on System default. */
const claudeOnSystem = (value: HostUsageSnapshot) => {
  Object.assign(value.claude, { activeAccountId: null })
  Object.assign(value.rateLimits.claude, { usageMetadata: { readingAccount: host(null) } })
}

/** Claude's System default read with no credentials found, cached while A is in use. */
const noCredentials = (value: HostUsageSnapshot) => {
  value.rateLimits.inactiveClaudeAccounts = [
    {
      accountId: 'claude-system-default',
      rateLimits: {
        ...value.rateLimits.claude,
        session: null,
        weekly: null,
        fableWeekly: null,
        status: 'unavailable',
        updatedAt: NOW - MINUTE,
        usageMetadata: { attemptedAccount: host(null), failureKind: 'missing-credentials' }
      },
      updatedAt: NOW,
      isFetching: false
    }
  ]
}

/** A provider's System default as the host says it: signed in at first, nobody or someone else
 *  there when read right before the switch, in use after it; and the host's answer to the switch. */
type Provider = {
  id: 'claude' | 'chatgpt'
  method: 'accounts.selectClaude' | 'accounts.selectCodex'
  signedIn: () => HostUsageSnapshot
  nobody: () => HostUsageSnapshot
  someoneElse: () => HostUsageSnapshot
  inUse: () => HostUsageSnapshot
  answer: () => unknown
  /** A saved account other than the one in use, and its id. */
  saved: { name: string; accountId: string }
}

const PROVIDERS: Record<string, Provider> = {
  ChatGPT: {
    id: 'chatgpt',
    method: 'accounts.selectCodex',
    signedIn: () => snapshot(secondCodex, codexSystem('cli@example.test')),
    nobody: () => snapshot(secondCodex, codexSystem(null)),
    someoneElse: () => snapshot(secondCodex, codexSystem('other@example.test')),
    inUse: () => snapshot(secondCodex, codexSystem('cli@example.test', true)),
    answer: () => snapshot(secondCodex, codexSystem('cli@example.test', true)).codex,
    saved: { name: 'second@example.test', accountId: 'acct-codex-b' }
  },
  Claude: {
    id: 'claude',
    method: 'accounts.selectClaude',
    signedIn: () => snapshot(),
    nobody: () => snapshot(noCredentials),
    someoneElse: () =>
      snapshot((value) => {
        Object.assign(value.claude, { systemDefaultOrganizationUuid: 'org-uuid-other-3c' })
      }),
    inUse: () => snapshot(claudeOnSystem),
    answer: () => snapshot(claudeOnSystem).claude,
    saved: { name: 'person@example.test', accountId: 'acct-claude-b' }
  }
}

type Harness = ReturnType<typeof usageHarness>

/** The sheet with the provider's System default signed in by the host's last word, and a switch
 *  to it pressed: the list read first is out. */
function pressed(provider: Provider) {
  const setup = usageHarness()
  setup.push({ type: 'ready', rosterRevision: 1, snapshot: provider.signedIn() })
  expect(setup.row(provider.id, SYSTEM)?.blocked).toBeNull()
  expect(setup.accounts(provider.id)?.held).toBe(false)
  const outcome = setup.switchTo(provider.id, SYSTEM)
  expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
  expect(setup.sentOf(provider.method)).toEqual([])
  expect(setup.last().switching).toMatchObject({ provider: provider.id })
  return { setup, outcome }
}

/** What happens to the list read right before the switch, and the reason the switch fails. */
const STOPS: Record<string, { act: (setup: Harness, provider: Provider) => void; reason: string }> =
  {
    'it finds nobody signed in there': {
      act: (setup, provider) => setup.answerReadFirst(provider.nobody()),
      reason: 'needs-sign-in'
    },
    'it finds someone else signed in there': {
      act: (setup, provider) => setup.answerReadFirst(provider.someoneElse()),
      reason: 'gone'
    },
    'it fails on the way': {
      act: (setup) => setup.pending.at(-1)?.fail(new Error('socket closed')),
      reason: 'offline'
    },
    'the host refuses it': {
      act: (setup) =>
        setup.pending.at(-1)?.refuse('internal_error', 'Codex usage endpoint returned 500'),
      reason: 'refused'
    },
    'its answer can’t be read': {
      act: (setup) => setup.answerReadFirst({ claude: 'not a roster' }),
      reason: 'unsupported'
    },
    'the connection changes before it answers': {
      act: (setup, provider) => {
        setup.link.generation += 1
        setup.answerReadFirst(provider.signedIn())
      },
      reason: 'gone'
    },
    'the stream opens again before it answers': {
      act: (setup, provider) => {
        const read = setup.pending.at(-1)
        setup.stop()
        setup.usage.subscribeUsage((state) => setup.states.push(state))
        read?.reply(provider.signedIn())
      },
      reason: 'gone'
    },
    'a frame PodChat couldn’t take arrives before it answers': {
      act: (setup, provider) => {
        const read = setup.pending.at(-1)
        const refused = provider.signedIn()
        refused.rateLimits.claude.session.usedPercent = 104
        setup.push({ type: 'snapshot', rosterRevision: 3, snapshot: refused })
        read?.reply(provider.signedIn())
      },
      reason: 'gone'
    }
  }

describe('a switch to System default, the list read right before it is sent', () => {
  for (const [name, provider] of Object.entries(PROVIDERS)) {
    it(`sends it once that list finds someone signed in there, and says it done, ${name}`, async () => {
      const { setup, outcome } = pressed(provider)
      setup.answerReadFirst(provider.signedIn())
      await settle()
      expect(setup.sentOf(provider.method)).toEqual([[provider.method, { accountId: null }]])
      setup.pending.at(-1)?.reply(provider.answer())
      await settle()
      expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
      setup.pending.at(-1)?.reply(provider.inUse())
      await expect(outcome).resolves.toEqual({ status: 'ok' })
      expect(setup.inUse(provider.id)).toBe(SYSTEM)
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
    })

    for (const [stop, { act, reason }] of Object.entries(STOPS)) {
      it(`sends nothing where ${stop}, ${name}`, async () => {
        const { setup, outcome } = pressed(provider)
        act(setup, provider)
        await expect(outcome).resolves.toEqual({ status: 'failed', reason })
        expect(setup.sentOf(provider.method)).toEqual([])
        expect(setup.last().switching).toBeNull()
      })
    }

    it(`shows what that list found where it finds nobody signed in there, ${name}`, async () => {
      const { setup, outcome } = pressed(provider)
      setup.answerReadFirst(provider.nobody())
      await outcome
      expect(setup.accounts(provider.id)?.held).toBe(false)
      expect(setup.row(provider.id, SYSTEM)?.blocked ?? 'gone').not.toBeNull()
      await expect(setup.switchTo(provider.id, SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      expect(setup.sentOf('accounts.list')).toHaveLength(1)
      expect(setup.sentOf(provider.method)).toEqual([])
    })

    it(`sends a switch to a saved account at once, no list read first, ${name}`, async () => {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: provider.signedIn() })
      void setup.switchTo(provider.id, provider.saved.name)
      expect(setup.sent()).toEqual([[provider.method, { accountId: provider.saved.accountId }]])
    })
  }
})
