// A Claude or ChatGPT switch against what arrives while it runs, from the Round 2 reviews' own
// sequences: a frame from the PC, a stream opened again, a read back that removes or signs out,
// a refusal whose read back fails, a System default known to have no login, an unknown auth kind.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import {
  MINUTE,
  hostUsageSnapshot,
  usageHarness,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'

const NOW = Date.UTC(2026, 11, 12, 3, 40)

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
const B = 'person@example.test'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** Claude on one of its logins: a saved account's id, or null for System default. */
const claudeOn = (id: string | null) => (value: HostUsageSnapshot) => {
  Object.assign(value.claude, { activeAccountId: id })
  Object.assign(value.rateLimits.claude, { usageMetadata: { readingAccount: host(id) } })
}

const withoutA = (value: HostUsageSnapshot) => {
  value.claude.accounts.splice(0, 1)
}

const withoutB = (value: HostUsageSnapshot) => {
  value.claude.accounts.splice(1, 1)
}

/** ChatGPT on a saved account or System default, with System default signed in or out. */
const codexOn = (id: string | null, signedIn: boolean) => (value: HostUsageSnapshot) => {
  Object.assign(value.codex, {
    activeAccountId: id,
    activeAccountIdsByRuntime: { host: id, wsl: {} },
    systemDefault: {
      hasAuth: signedIn,
      authKind: signedIn ? 'oauth' : 'none',
      email: 'cli@example.test'
    }
  })
  Object.assign(value.rateLimits.codex, { usageMetadata: { readingAccount: host(id) } })
}

describe('a switch’s answer after the PC moved meanwhile', () => {
  it('never puts back what a frame from the PC moved: read back and said as unknown (Sol M3)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    // The PC moves Claude to System default before the host answers.
    setup.push({ type: 'snapshot', snapshot: snapshot(claudeOn(null)) })
    expect(setup.inUse()).toBe(SYSTEM)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    expect(setup.inUse()).toBe(SYSTEM)
    setup.pending[1].reply(snapshot(claudeOn(null)))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe(SYSTEM)
  })

  it('never brings back a login removed by a frame, on the same stream or one opened again (Astra M1)', async () => {
    for (const how of ['same stream', 'opened again'] as const) {
      const setup = usageHarness()
      setup.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a')) })
      const outcome = setup.switchTo('claude', B)
      if (how === 'opened again') {
        setup.stop()
        setup.usage.subscribeUsage((state) => setup.states.push(state))
        setup.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a'), withoutB) })
      } else {
        setup.push({ type: 'snapshot', snapshot: snapshot(claudeOn('acct-claude-a'), withoutB) })
      }
      expect(setup.names('claude')).toEqual(['Person', SYSTEM])
      // The host's late answer still names B in use.
      setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
      await settle()
      expect(setup.names('claude')).toEqual(['Person', SYSTEM])
      setup.pending[1].reply(snapshot(claudeOn('acct-claude-a'), withoutB))
      await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
      expect(setup.names('claude')).toEqual(['Person', SYSTEM])
      expect(setup.inUse()).toBe('Person')
    }
  })
})

describe('the read back after a switch the host confirmed', () => {
  it('shows a login removed or a System default signed out meanwhile, and nothing goes there (Astra B2)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(codexOn(null, true)) })
    expect(setup.inUse('chatgpt')).toBe(SYSTEM)
    const outcome = setup.switchTo('chatgpt', B)
    setup.pending[0].reply(snapshot(codexOn('acct-codex-a', true)).codex)
    await settle()
    const signedOut = {
      key: setup.keyOf('chatgpt', SYSTEM),
      revision: setup.revisionOf('chatgpt')
    }
    // The read back: A in use, and System default has no login any more.
    setup.pending[1].reply(snapshot(codexOn('acct-codex-a', false)))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.accounts('chatgpt')).toBeNull()
    await expect(
      setup.usage.switchUsageAccount('chatgpt', signedOut.key, signedOut.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sentOf('accounts.selectCodex')).toHaveLength(1)

    // Claude: B in use, A removed by the time the read back comes.
    const claude = usageHarness()
    claude.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a')) })
    const switched = claude.switchTo('claude', B)
    claude.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    const removed = { key: claude.keyOf('claude', 'Person'), revision: claude.revisionOf('claude') }
    claude.pending[1].reply(snapshot(claudeOn('acct-claude-b'), withoutA))
    await expect(switched).resolves.toEqual({ status: 'ok' })
    expect(claude.names('claude')).toEqual([B, SYSTEM])
    await expect(
      claude.usage.switchUsageAccount('claude', removed.key, removed.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(claude.sentOf('accounts.selectClaude')).toHaveLength(1)
  })
})

describe('a refusal whose read back fails', () => {
  it('is said as unknown, never as a plain refusal (Sol M3, Astra M3)', async () => {
    for (const late of ['refused', 'lost'] as const) {
      const setup = usageHarness()
      setup.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a')) })
      const outcome = setup.switchTo('claude', B)
      setup.pending[0].refuse('internal_error', 'Could not move the running terminals.')
      await settle()
      if (late === 'refused') {
        setup.pending[1].refuse('internal_error', 'Accounts are busy.')
      } else {
        setup.pending[1].fail(markRpcDeliveryUnknown(new Error('Request timed out')))
      }
      await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    }
  })
})

describe('Claude’s System default known to have no login', () => {
  it('stays unpickable when the next snapshot only leaves its reading out (Astra B3)', async () => {
    const setup = usageHarness()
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
            usageMetadata: {
              attemptedAccount: host(null),
              failureKind: 'missing-credentials'
            }
          },
          updatedAt: NOW,
          isFetching: false
        }
      ]
    }
    setup.push({ type: 'ready', snapshot: snapshot(noCredentials) })
    expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
    const key = setup.keyOf('claude', SYSTEM)
    setup.push({ type: 'snapshot', snapshot: snapshot() })
    expect(setup.keyOf('claude', SYSTEM)).toBe(key)
    expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
    await expect(setup.switchTo('claude', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
    // A reading of that login that came out fine makes it one to pick again.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'claude-system-default',
            rateLimits: {
              ...value.rateLimits.claude,
              updatedAt: NOW,
              usageMetadata: { readingAccount: host(null) }
            },
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    })
    expect(setup.row('claude', SYSTEM)?.blocked).toBeNull()
  })
})

describe('ChatGPT’s System default by its kind of login', () => {
  it('is listed only for a kind the host’s contract names, or none from an older host', () => {
    const cases: [unknown, boolean][] = [
      ['oauth', true],
      ['api-key', true],
      [undefined, true],
      ['none', false],
      [4, false],
      ['oauth2', false],
      [null, false]
    ]
    for (const [authKind, listed] of cases) {
      const setup = usageHarness()
      setup.push({
        type: 'ready',
        snapshot: snapshot((value) => {
          Object.assign(value.codex, {
            systemDefault:
              authKind === undefined
                ? { hasAuth: true, email: 'cli@example.test' }
                : { hasAuth: true, authKind, email: 'cli@example.test' }
          })
        })
      })
      expect(setup.names('chatgpt'), String(authKind)).toEqual(listed ? [B, SYSTEM] : undefined)
    }
  })
})
