// The order the usage sheet's rosters follow, from the Round 2 reviews' own sequences: lists asked
// together, a usage update of another provider, a whole snapshot going back to the stream's old
// roster, a frame PodChat couldn't take, and a late list from before another sign-in.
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
const SYSTEM = 'システム既定'
const B = 'person@example.test'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** ChatGPT's System default, signed in or out. */
const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) =>
  Object.assign(value.codex, {
    systemDefault: { hasAuth, authKind: hasAuth ? 'oauth' : 'none', email: 'cli@example.test' }
  })

/** Claude's saved B gone from the host. */
const withoutB = (value: HostUsageSnapshot) => {
  value.claude.accounts.splice(1, 1)
}

/** A usage update of Claude's card alone, as the host sends it between whole snapshots. */
function claudeUpdate(usedPercent: number, rosterRevision = 1) {
  const reading = hostUsageSnapshot(NOW).rateLimits.claude
  return {
    type: 'usageDelta',
    rosterRevision,
    updates: [
      {
        provider: 'claude',
        accountId: null,
        isFetching: false,
        rateLimits: {
          ...reading,
          session: { ...reading.session, usedPercent },
          updatedAt: NOW + MINUTE
        }
      }
    ]
  }
}

/** The question asked about a login now: its key, under the list's revision now. */
function ask(setup: ReturnType<typeof usageHarness>, id: 'claude' | 'chatgpt', name: string) {
  return { key: setup.keyOf(id, name), revision: setup.revisionOf(id) }
}

describe('lists asked together', () => {
  it('each take their own number: the later one answering last still lands (Astra B1)', async () => {
    for (const asked of ['codex', 'claude'] as const) {
      const setup = usageHarness()
      setup.push({ type: 'ready', snapshot: snapshot(codexDefault(true)) })
      const question = asked === 'codex' ? ask(setup, 'chatgpt', SYSTEM) : ask(setup, 'claude', B)
      // The sheet's own read as it opens, then 今すぐ更新 before it answers.
      setup.usage.readStaleUsage()
      void setup.usage.refreshUsage()
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
      setup.pending[0].reply(snapshot(codexDefault(true)))
      await settle()
      // The later list says the PC signed System default out, or removed B.
      setup.pending[1].reply(
        asked === 'codex' ? snapshot(codexDefault(false)) : snapshot(codexDefault(true), withoutB)
      )
      await settle()
      if (asked === 'codex') {
        expect(setup.accounts('chatgpt')).toBeNull()
      } else {
        expect(setup.names('claude')).toEqual(['Person', SYSTEM])
      }
      const provider = asked === 'codex' ? 'chatgpt' : 'claude'
      await expect(
        setup.usage.switchUsageAccount(provider, question.key, question.revision)
      ).resolves.toEqual({ status: 'failed', reason: 'gone' })
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      expect(setup.sentOf('accounts.selectClaude')).toEqual([])
    }
  })
})

describe('a usage update of another provider', () => {
  it('never shuts out a list that signs System default out, however it was asked (Sol B1, Astra B2)', async () => {
    for (const how of ['refresh', 'stale'] as const) {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
      const question = ask(setup, 'chatgpt', SYSTEM)
      if (how === 'refresh') {
        void setup.usage.refreshUsage()
      } else {
        setup.usage.readStaleUsage()
      }
      // Claude's numbers alone move while the list is out.
      setup.push(claudeUpdate(9))
      expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(9)
      setup.pending[0].reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.accounts('chatgpt')).toBeNull()
      await expect(
        setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
      ).resolves.toEqual({ status: 'failed', reason: 'gone' })
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    }
  })
})

describe('a frame repeating the stream’s old roster after a later list', () => {
  it('holds at once on a snapshot going back to signed out, though it repeats the stream’s last roster, until a read after it (Astra B2, Sol B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.names('chatgpt')).toEqual([B, SYSTEM])
    const question = ask(setup, 'chatgpt', SYSTEM)
    // A new whole snapshot: signed out again, the same roster as the stream's last.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    await expect(
      setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
    ).resolves.toMatchObject({ status: 'failed' })
    // The read asked after it says signed out: System default goes.
    setup.pending[1].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('takes the later list back when the frame was only a usage update of the old roster', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    const question = ask(setup, 'chatgpt', SYSTEM)
    setup.push(claudeUpdate(12))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    // The list asked after it says the host still holds a login there: the question stands.
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    expect(setup.revisionOf('chatgpt')).toBe(question.revision)
    void setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
    setup.answerReadFirst(snapshot(codexDefault(true)))
    await settle()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: null }]
    ])
  })
})

describe('a frame PodChat couldn’t take', () => {
  it('is never undone by a list asked before it, only by one asked after (Sol M4, Astra B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    setup.usage.readStaleUsage()
    // A usage update of another roster revision: the official decoder refuses it.
    setup.push(claudeUpdate(9, 7))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    // The read asked before it answers first: still held.
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    const held = ask(setup, 'chatgpt', SYSTEM)
    await expect(
      setup.usage.switchUsageAccount('chatgpt', held.key, held.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    // The stand-in asked after it: System default is signed out now.
    setup.pending[1].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('comes back per provider once read again, even before any good frame (Astra M5)', async () => {
    const setup = usageHarness()
    const broken = (value: HostUsageSnapshot) => {
      value.rateLimits.claude.session.usedPercent = 101
    }
    // The very first frame is refused whole: Claude's card is out of range.
    setup.push({ type: 'ready', snapshot: snapshot(broken, codexDefault(true)) })
    expect(setup.last().usage).toBeNull()
    setup.pending[0].reply(snapshot(broken, codexDefault(true)))
    await settle()
    expect(setup.last().live).toBe(true)
    expect(setup.provider('claude')?.state).toBe('failed')
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    void setup.switchTo('chatgpt', SYSTEM)
    setup.answerReadFirst(snapshot(broken, codexDefault(true)))
    await settle()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: null }]
    ])
  })

  it('comes back when Gemini’s own list answers before the stand-in (Astra M5)', async () => {
    const setup = usageHarness([
      ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
      PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
    ])
    const twoLogins = (value: HostUsageSnapshot) => {
      value.rateLimits.antigravityAccounts.push({
        accountId: 'ag-account-66',
        email: 'second@example.test',
        active: false,
        selected: false,
        rateLimits: null
      })
    }
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(twoLogins) })
    setup.push(claudeUpdate(9, 4))
    expect(setup.sent().map(([method]) => method)).toEqual([
      'accounts.antigravityList',
      'accounts.list'
    ])
    setup.pending[0].reply({
      accounts: [
        { id: 'ag-account-55', email: 'person@example.test' },
        { id: 'ag-account-66', email: 'second@example.test' }
      ],
      activeAccountId: 'ag-account-55',
      selectedAccountId: 'ag-account-55',
      currentAccount: null,
      chatUsesAgy: true
    })
    await settle()
    expect(setup.accounts('claude')?.held).toBe(true)
    setup.pending[1].reply(snapshot(twoLogins))
    await settle()
    expect(setup.accounts('claude')?.held).toBe(false)
    expect(setup.accounts('gemini')?.held).toBe(false)
    void setup.switchTo('claude', B)
    expect(setup.sentOf('accounts.selectClaude')).toEqual([
      ['accounts.selectClaude', { accountId: 'acct-claude-b' }]
    ])
  })
})

describe('a late list’s numbers', () => {
  it('never land under another sign-in behind the same saved account (Sol M2, Astra M2)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot() })
    setup.usage.readStaleUsage()
    // The PC signs someone else in behind B; the host has no reading of them yet.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        Object.assign(value.claude.accounts[1], { email: 'other@example.test', displayName: '別' })
      })
    })
    expect(setup.row('claude', '別')?.reading.state).toBe('unread')
    // The list asked before answers with the previous B and that sign-in's 92%.
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'acct-claude-b',
            rateLimits: {
              ...value.rateLimits.claude,
              session: { ...value.rateLimits.claude.session, usedPercent: 92 },
              updatedAt: NOW,
              usageMetadata: { readingAccount: host('acct-claude-b') }
            },
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    )
    await settle()
    expect(setup.names('claude')).toEqual(['Person', '別', SYSTEM])
    expect(setup.row('claude', '別')?.reading).toMatchObject({ state: 'unread', groups: [] })
    expect(JSON.stringify(setup.last().usage)).not.toContain('"usedPercent":92')
  })

  it('never carries over a shared login’s numbers or mark once System default’s organisation moves (Astra M2)', () => {
    const setup = usageHarness()
    const shared =
      (organizationUuid: string, usedPercent: number, updatedAt: number) =>
      (value: HostUsageSnapshot) => {
        Object.assign(value.claude, {
          systemDefaultEmail: 'person@example.test',
          systemDefaultOrganizationUuid: organizationUuid
        })
        Object.assign(value.claude.accounts[0], {
          runsOnSystemDefault: true,
          organizationUuid: undefined
        })
        Object.assign(value.rateLimits.claude, {
          session: { ...value.rateLimits.claude.session, usedPercent },
          updatedAt,
          usageMetadata: { readingAccount: host(null) }
        })
      }
    setup.push({ type: 'ready', snapshot: snapshot(shared('org-uuid-default-2b', 3, NOW)) })
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(3)
    const mark = setup.provider('claude')?.activeMark
    // Another organisation signs in to System default; its first reading is a moment older.
    setup.push({ type: 'snapshot', snapshot: snapshot(shared('org-uuid-next', 79, NOW - 1)) })
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(79)
    expect(setup.provider('claude')?.activeMark).not.toBe(mark)
  })
})
