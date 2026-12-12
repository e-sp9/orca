// When a switch is said done, from the Round 4 and 5 reviews' own sequences: every answer asked since
// it was sent must name the login switched to signed in as it was (and not needing a sign-in again),
// even one the rosters didn't take because a frame had moved them already; where Gemini's new
// launches put the selected login back, both reads back must come and name it selected; and an
// email that isn't one never says Claude's System default has a login.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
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
const UNKNOWN = { status: 'failed', reason: 'unknown-result' }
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

/** Claude's saved B, the same id, signed in as someone else. */
const otherB = (value: HostUsageSnapshot) => {
  Object.assign(value.claude.accounts[1], { email: 'other@example.test' })
}

describe('a Claude switch whose answer the rosters didn’t take', () => {
  it('is said unknown where the answer names the login switched to signed in as someone else (Sol M1, Astra M1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    // The stream names B first: the answer that follows moves nothing.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(claudeOn('acct-claude-b'))
    })
    expect(setup.inUse()).toBe(B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b'), otherB).claude)
    await settle()
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('is said unknown where the read back the rosters didn’t take names it so (Astra M1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    // While the read back is out, the stream names B: the read back, asked before, moves nothing,
    // but holds Claude, so it is read back once more after the frame.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(claudeOn('acct-claude-b'))
    })
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b'), otherB))
    await settle()
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    setup.pending[2].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual(UNKNOWN)
    expect(setup.inUse()).toBe(B)
  })

  it('is said done where every answer names the login as it was, whichever came first', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(claudeOn('acct-claude-b'))
    })
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
  })
})

/** Claude's saved B, the same id, email and organisation, but the host needs it signed in again. */
const needsB = (value: HostUsageSnapshot) => {
  Object.assign(value.claude.accounts[1], { needsSignIn: true })
}

describe('a Claude switch to a login the host says needs signing in again', () => {
  it('is said unknown whichever answer says so: the switch’s, the read back’s, or both (Astra R5 M1)', async () => {
    for (const where of ['answer', 'read back', 'both'] as const) {
      const setup = usageHarness()
      setup.push({
        type: 'ready',
        rosterRevision: 1,
        snapshot: snapshot(claudeOn('acct-claude-a'))
      })
      const outcome = setup.switchTo('claude', B)
      const answer = where === 'read back' ? [] : [needsB]
      const back = where === 'answer' ? [] : [needsB]
      setup.pending[0].reply(snapshot(claudeOn('acct-claude-b'), ...answer).claude)
      await settle()
      setup.pending[1].reply(snapshot(claudeOn('acct-claude-b'), ...back))
      await expect(outcome, where).resolves.toEqual(UNKNOWN)
    }
  })

  it('is said unknown where only a read back the rosters didn’t take says so (Astra R5 M1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(claudeOn('acct-claude-a')) })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(snapshot(claudeOn('acct-claude-b')).claude)
    await settle()
    // The stream names B, signed in, while the read back is out: the read back moves nothing,
    // but holds Claude, so it is read back once more after the frame.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(claudeOn('acct-claude-b'))
    })
    setup.pending[1].reply(snapshot(claudeOn('acct-claude-b'), needsB))
    await settle()
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    setup.pending[2].reply(snapshot(claudeOn('acct-claude-b')))
    await expect(outcome).resolves.toEqual(UNKNOWN)
    expect(setup.inUse()).toBe(B)
  })
})

describe('a ChatGPT switch to System default whose answer the rosters didn’t take', () => {
  /** ChatGPT's System default signed in, as `email`, and in use or not. */
  const codexSystem =
    (email: string, inUse: boolean) =>
    (value: HostUsageSnapshot): void => {
      Object.assign(value.codex, {
        systemDefault: { hasAuth: true, authKind: 'oauth', email },
        activeAccountId: inUse ? null : 'acct-codex-a',
        activeAccountIdsByRuntime: { host: inUse ? null : 'acct-codex-a', wsl: {} }
      })
      Object.assign(value.rateLimits.codex, {
        usageMetadata: { readingAccount: host(inUse ? null : 'acct-codex-a') }
      })
    }

  it('is said unknown where the answer names System default signed in as someone else (Sol M1)', async () => {
    const setup = usageHarness()
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(codexSystem('cli@example.test', false))
    })
    const outcome = setup.switchTo('chatgpt', SYSTEM)
    setup.answerReadFirst(snapshot(codexSystem('cli@example.test', false)))
    await settle()
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(codexSystem('cli@example.test', true))
    })
    setup.pending[1].reply(snapshot(codexSystem('someone@example.test', true)).codex)
    await settle()
    setup.pending[2].reply(snapshot(codexSystem('cli@example.test', true)))
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })
})

const BOTH = [
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
]
const SECOND = 'second@example.test'
const RESTORES = { restoresSelectionAtLaunch: true }
const LIST = 'accounts.list'
const GOOGLE = 'accounts.antigravityList'
const SELECT = 'accounts.antigravitySelect'

/** Two saved Google logins, the first in use and selected. */
function geminiSnapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  return snapshot(
    (value) => {
      value.rateLimits.antigravityAccounts.push({
        accountId: 'ag-account-66',
        email: SECOND,
        active: false,
        selected: false,
        rateLimits: null
      })
    },
    ...bends
  )
}

/** agy on the second login, `selected` the one new launches use. */
const secondInUse =
  (selected = 'ag-account-66') =>
  (value: HostUsageSnapshot) => {
    for (const entry of value.rateLimits.antigravityAccounts) {
      Object.assign(entry, {
        active: entry.accountId === 'ag-account-66',
        selected: entry.accountId === selected
      })
    }
    Object.assign(value.rateLimits.antigravity, {
      usageMetadata: { account: { id: 'ag-account-66', email: SECOND } }
    })
  }

/** As the host sends it: `selected` on the selected login alone. */
const selectedOnly = (value: HostUsageSnapshot) => {
  for (const entry of value.rateLimits.antigravityAccounts) {
    if (!entry.selected) {
      Reflect.deleteProperty(entry, 'selected')
    }
  }
}

/** As an older host sends it: `selected` on none. */
const noSelected = (value: HostUsageSnapshot) => {
  for (const entry of value.rateLimits.antigravityAccounts) {
    Reflect.deleteProperty(entry, 'selected')
  }
}

/** The host's own list of its Google logins. */
function listed(active: string, extra: Record<string, unknown> = {}) {
  return {
    accounts: [
      { id: 'ag-account-55', email: B },
      { id: 'ag-account-66', email: SECOND }
    ],
    activeAccountId: active,
    selectedAccountId: active,
    currentAccount: null,
    chatUsesAgy: true,
    ...extra
  }
}

const nth = (setup: ReturnType<typeof usageHarness>, index: number, method: string) => {
  expect(setup.pending[index]?.method, `request ${index}`).toBe(method)
  return setup.pending[index]
}

/** A switch to the second Google login where new launches put the selected one back, answered
 *  with it in use and selected. */
async function switched() {
  const setup = usageHarness(BOTH)
  setup.push({ type: 'ready', rosterRevision: 1, snapshot: geminiSnapshot() })
  nth(setup, 0, GOOGLE).reply(listed('ag-account-55', RESTORES))
  await settle()
  const outcome = setup.switchTo('gemini', SECOND)
  await settle()
  nth(setup, 1, GOOGLE).reply(listed('ag-account-55', RESTORES))
  await settle()
  nth(setup, 2, SELECT).reply(listed('ag-account-66', RESTORES))
  await settle()
  return { setup, outcome }
}

describe('a Gemini switch where new launches put the selected login back', () => {
  it('is said unknown where Gemini’s list, the usage list or both couldn’t be read back (Astra M1)', async () => {
    for (const failed of ['google', 'usage', 'both'] as const) {
      const { setup, outcome } = await switched()
      const google = nth(setup, 3, GOOGLE)
      if (failed === 'usage') {
        google.reply(listed('ag-account-66', RESTORES))
      } else {
        google.fail(new Error('socket closed'))
      }
      await settle()
      const list = nth(setup, 4, LIST)
      if (failed === 'google') {
        list.reply(geminiSnapshot(secondInUse(), selectedOnly))
      } else {
        list.fail(new Error('socket closed'))
      }
      await expect(outcome, failed).resolves.toEqual(UNKNOWN)
    }
  })

  it('is said unknown where Gemini’s list failed and the usage list, taken or not, can’t say the login selected is it (Sol M2, Astra M1)', async () => {
    for (const usage of ['leaves selected out', 'names another, after the stream'] as const) {
      const { setup, outcome } = await switched()
      nth(setup, 3, GOOGLE).fail(new Error('socket closed'))
      await settle()
      const list = nth(setup, 4, LIST)
      if (usage === 'leaves selected out') {
        list.reply(geminiSnapshot(secondInUse(), noSelected))
      } else {
        setup.push({
          type: 'snapshot',
          rosterRevision: 2,
          snapshot: geminiSnapshot(secondInUse(), selectedOnly)
        })
        list.reply(geminiSnapshot(secondInUse('ag-account-55'), selectedOnly))
      }
      await expect(outcome, usage).resolves.toEqual(UNKNOWN)
    }
  })

  it('is said done where both lists come back naming it in use and selected, as the host marks them', async () => {
    const { setup, outcome } = await switched()
    nth(setup, 3, GOOGLE).reply(listed('ag-account-66', RESTORES))
    await settle()
    nth(setup, 4, LIST).reply(geminiSnapshot(secondInUse(), selectedOnly))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.inUse('gemini')).toBe(SECOND)
  })
})

/** Claude's System default read with no credentials found, cached while another login is in use. */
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

describe('Claude’s System default known to have no login', () => {
  it('stays unpickable when the host names an email that isn’t one (Sol B2, Astra m3)', async () => {
    for (const email of ['@', 'user@', '@example.com', 'a@@b', 'a b@example.test', 'a@b/c']) {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(noCredentials) })
      expect(setup.row('claude', SYSTEM)?.blocked, email).toBe('needs-sign-in')
      setup.push({
        type: 'snapshot',
        rosterRevision: 2,
        snapshot: snapshot((value) => {
          Object.assign(value.claude, { systemDefaultEmail: email })
        })
      })
      expect(setup.row('claude', SYSTEM)?.blocked, email).toBe('needs-sign-in')
      expect(setup.row('claude', SYSTEM)?.detail, email).toBeNull()
      await expect(setup.switchTo('claude', SYSTEM), email).resolves.toEqual({
        status: 'failed',
        reason: 'needs-sign-in'
      })
      expect(setup.sentOf('accounts.selectClaude'), email).toEqual([])
    }
  })

  it('can be picked once the host names one that is', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(noCredentials) })
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot((value) => {
        Object.assign(value.claude, { systemDefaultEmail: 'cli@example.test' })
      })
    })
    expect(setup.row('claude', SYSTEM)?.blocked).toBeNull()
    void setup.switchTo('claude', SYSTEM)
    setup.answerReadFirst(
      snapshot((value) => {
        Object.assign(value.claude, { systemDefaultEmail: 'cli@example.test' })
      })
    )
    await settle()
    expect(setup.sentOf('accounts.selectClaude')).toEqual([
      ['accounts.selectClaude', { accountId: null }]
    ])
  })
})
