// What a Claude or ChatGPT switch says it did, from the Round 3 reviews' own sequences: the stream
// naming the login before the host's answer does, a frame going back to the login before while the
// list is read back, the login switched to signed in as someone else, and Claude's System default
// known to have no login across a stream opened again, a failed read and a move off it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('a switch the stream names before the host answers', () => {
  it('is said done when the answer and the read back name the same login (Sol M2, Astra M1)', async () => {
    for (const order of ['stream first', 'answer first'] as const) {
      const setup = usageHarness()
      setup.push({
        type: 'ready',
        rosterRevision: 1,
        snapshot: snapshot(claudeOn('acct-claude-a'))
      })
      const outcome = setup.switchTo('claude', B)
      if (order === 'stream first') {
        // The host applies the switch and publishes it before its answer comes.
        setup.push({
          type: 'snapshot',
          rosterRevision: 2,
          snapshot: snapshot(claudeOn('acct-claude-b'))
        })
        expect(setup.inUse()).toBe(B)
      }
      setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
      await settle()
      if (order === 'answer first') {
        setup.push({
          type: 'snapshot',
          rosterRevision: 2,
          snapshot: snapshot(claudeOn('acct-claude-b'))
        })
      }
      setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
      await expect(outcome, order).resolves.toEqual({ status: 'ok' })
      expect(setup.inUse()).toBe(B)
    }
  })

  it('is said unknown when the stream named a third login between, whatever the answer says', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(claudeOn(null)) })
    setup.push({
      type: 'snapshot',
      rosterRevision: 3,
      snapshot: snapshot(claudeOn('acct-claude-b'))
    })
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
  })
})

/** A usage update of Claude's card alone: the stream's roster as its last whole snapshot said. */
function claudeUpdate(rosterRevision: number) {
  const reading = snapshot(claudeOn('acct-claude-a')).rateLimits.claude
  return {
    type: 'usageDelta',
    rosterRevision,
    updates: [
      {
        provider: 'claude',
        accountId: null,
        isFetching: false,
        rateLimits: { ...reading, updatedAt: NOW + MINUTE }
      }
    ]
  }
}

describe('a frame going back to the login before while the list is read back', () => {
  it('is never said done while a usage update of the old roster holds the list: one more read after it decides (Astra M1)', async () => {
    for (const after of ['acct-claude-b', 'acct-claude-a'] as const) {
      const setup = usageHarness()
      setup.push({
        type: 'ready',
        rosterRevision: 1,
        snapshot: snapshot(claudeOn('acct-claude-a'))
      })
      const outcome = setup.switchTo('claude', B)
      setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
      await settle()
      expect(setup.inUse()).toBe(B)
      // A usage update repeating the stream's roster (A in use) while the read back is out: it
      // can't be placed.
      setup.push(claudeUpdate(1))
      expect(setup.accounts('claude')?.held).toBe(true)
      setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
      await settle()
      expect(setup.sent()[2]).toEqual(['accounts.list', { refreshUsage: false }])
      setup.pending[2].reply(snapshot(claudeOn(after)))
      await expect(outcome, after).resolves.toEqual(
        after === 'acct-claude-b'
          ? { status: 'ok' }
          : { status: 'failed', reason: 'unknown-result' }
      )
      expect(setup.inUse()).toBe(after === 'acct-claude-b' ? B : 'Person')
      expect(setup.accounts('claude')?.held).toBe(false)
    }
  })

  it('is said unknown when a whole snapshot names the login before, even one repeating the stream’s last roster (Sol B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    // The host's next whole snapshot still names A: it is taken as it is, not held.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(claudeOn('acct-claude-a'))
    })
    expect(setup.inUse()).toBe('Person')
    expect(setup.accounts('claude')?.held).toBe(false)
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    // The read back was asked before that snapshot: A stays.
    expect(setup.inUse()).toBe('Person')
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
  })
})

describe('the login switched to signed in as someone else', () => {
  it('is said unknown, though the host names its saved account in use (Astra M2)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    const other = (value: HostUsageSnapshot) => {
      Object.assign(value.claude.accounts[1], { email: 'other@example.test' })
    }
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b'), other))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe('other@example.test')
  })
})

/** Claude's System default read with no credentials found, cached (another login in use) or in its
 *  own slot (in use). */
const noCredentials = (where: 'cached' | 'in use') => (value: HostUsageSnapshot) => {
  const failed = {
    ...value.rateLimits.claude,
    session: null,
    weekly: null,
    fableWeekly: null,
    status: 'unavailable',
    updatedAt: NOW - MINUTE,
    usageMetadata: { attemptedAccount: host(null), failureKind: 'missing-credentials' }
  }
  if (where === 'in use') {
    Object.assign(value.claude, { activeAccountId: null })
    Object.assign(value.rateLimits, { claude: failed })
    return
  }
  value.rateLimits.inactiveClaudeAccounts = [
    { accountId: 'claude-system-default', rateLimits: failed, updatedAt: NOW, isFetching: false }
  ]
}

/** Claude's System default's cached reading: one more failure for the network, or one with numbers. */
const systemRead = (kind: 'network' | 'fine', updatedAt: number) => (value: HostUsageSnapshot) => {
  const reading =
    kind === 'network'
      ? {
          ...value.rateLimits.claude,
          session: null,
          weekly: null,
          fableWeekly: null,
          status: 'error',
          updatedAt,
          usageMetadata: { attemptedAccount: host(null), failureKind: 'network' }
        }
      : { ...value.rateLimits.claude, updatedAt, usageMetadata: { readingAccount: host(null) } }
  value.rateLimits.inactiveClaudeAccounts = [
    { accountId: 'claude-system-default', rateLimits: reading, updatedAt, isFetching: false }
  ]
}

describe('Claude’s System default known to have no login', () => {
  it('stays unpickable across a stream opened again that leaves its reading out (Astra B3)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(noCredentials('cached')) })
    expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.push({ type: 'ready', snapshot: snapshot() })
    expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
    await expect(setup.switchTo('claude', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
  })

  it('stays unpickable when its next read fails for the network, at the same time or later (Astra B3)', async () => {
    for (const updatedAt of [NOW - MINUTE, NOW - MINUTE + 1]) {
      const setup = usageHarness()
      setup.push({ type: 'ready', snapshot: snapshot(noCredentials('cached')) })
      setup.push({ type: 'snapshot', snapshot: snapshot(systemRead('network', updatedAt)) })
      expect(setup.row('claude', SYSTEM)?.blocked, String(updatedAt)).toBe('needs-sign-in')
      await expect(setup.switchTo('claude', SYSTEM)).resolves.toEqual({
        status: 'failed',
        reason: 'needs-sign-in'
      })
      expect(setup.sentOf('accounts.selectClaude')).toEqual([])
    }
  })

  it('stays unpickable after Claude moved off it, from the reading it had while in use (Astra B3)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(noCredentials('in use')) })
    expect(setup.inUse()).toBe(SYSTEM)
    // The PC moves Claude to A; the next snapshot leaves System default's reading out.
    setup.push({ type: 'snapshot', snapshot: snapshot(claudeOn('acct-claude-a')) })
    expect(setup.inUse()).toBe('Person')
    expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
    await expect(setup.switchTo('claude', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
  })

  it('can be picked again once a reading of it has numbers, or the host names its email', async () => {
    const read = usageHarness()
    read.push({ type: 'ready', snapshot: snapshot(noCredentials('cached')) })
    read.push({ type: 'snapshot', snapshot: snapshot(systemRead('fine', NOW)) })
    expect(read.row('claude', SYSTEM)?.blocked).toBeNull()
    // An older reading arriving late never takes it back.
    read.push({ type: 'snapshot', snapshot: snapshot(noCredentials('cached')) })
    expect(read.row('claude', SYSTEM)?.blocked).toBeNull()

    const named = usageHarness()
    named.push({ type: 'ready', snapshot: snapshot(noCredentials('cached')) })
    named.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        Object.assign(value.claude, { systemDefaultEmail: 'cli@example.test' })
      })
    })
    expect(named.row('claude', SYSTEM)?.blocked).toBeNull()
    void named.switchTo('claude', SYSTEM)
    expect(named.sentOf('accounts.selectClaude')).toEqual([
      ['accounts.selectClaude', { accountId: null }]
    ])
  })
})
