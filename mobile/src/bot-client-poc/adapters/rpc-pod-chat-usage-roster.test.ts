import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import type { PodUsageState } from '../core/pod-usage-model'
import { createRpcPodChatUsage } from './rpc-pod-chat-usage'
import {
  MINUTE,
  deferredRpcClient,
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

function snapshot(bend?: (value: HostUsageSnapshot) => void): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  bend?.(value)
  return value
}

/** A cached reading of a Claude login, stamped with the login it names. */
function claudeReading(accountId: string | null, session: number, updatedAt = NOW - 2 * MINUTE) {
  return {
    ...hostUsageSnapshot(NOW).rateLimits.claude,
    session: {
      usedPercent: session,
      windowMinutes: 300,
      resetsAt: NOW + 60 * MINUTE,
      resetDescription: null
    },
    updatedAt,
    usageMetadata: { readingAccount: host(accountId) }
  }
}

const B = 'person@example.test'

describe('who is listed, apart from the readings', () => {
  it('never comes back from a list asked before the PC renamed a login', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot() })
    setup.usage.readStaleUsage()
    expect(setup.sent()).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    // The PC names B; the frame's own reading of the card is a moment older than the last.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        Object.assign(value.claude.accounts[1], { displayName: '個人用' })
        value.rateLimits.claude.updatedAt -= 1
      })
    })
    expect(setup.names('claude')).toEqual(['Person', '個人用', 'システム既定'])
    // The list answers late with the roster from before, and a newer card reading.
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.claude.session.usedPercent = 7
        value.rateLimits.claude.updatedAt = NOW
      })
    )
    await settle()
    expect(setup.names('claude')).toEqual(['Person', '個人用', 'システム既定'])
    // Its newer numbers still count.
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(7)
  })

  it('never brings back a System default signed out, from a list asked first and answered last', async () => {
    const setup = usageHarness()
    const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) =>
      Object.assign(value.codex, {
        systemDefault: { hasAuth, authKind: hasAuth ? 'oauth' : 'none', email: 'cli@example.test' }
      })
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.names('chatgpt')).toEqual(['person@example.test', 'システム既定'])
    await vi.advanceTimersByTimeAsync(MINUTE)
    // The sheet's own read, then 今すぐ更新; the PC signs System default out in between.
    setup.usage.readStaleUsage()
    void setup.usage.refreshUsage()
    expect(setup.pending).toHaveLength(3)
    setup.pending[2].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
  })

  it('keeps no answer it didn’t take for later: Gemini’s logins read afterwards bring nothing back', async () => {
    const setup = usageHarness([
      ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
      PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
    ])
    const twoLogins = (value: HostUsageSnapshot) =>
      Object.assign(value.rateLimits, {
        antigravityAccounts: [
          ...value.rateLimits.antigravityAccounts,
          {
            accountId: 'ag-account-66',
            email: 'second@example.test',
            active: false,
            selected: false,
            rateLimits: null
          }
        ]
      })
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    expect(setup.sent()).toEqual([['accounts.antigravityList', { runtime: 'host' }]])
    setup.usage.readStaleUsage()
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        twoLogins(value)
        Object.assign(value.claude.accounts[1], { displayName: '個人用' })
      })
    })
    // The late list isn't taken for Claude's roster; Gemini's logins arrive after it.
    setup.pending[1].reply(snapshot(twoLogins))
    await settle()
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
    expect(setup.inUse('gemini')).toBe('person@example.test')
    expect(setup.names('claude')).toEqual(['Person', '個人用', 'システム既定'])
  })
})

describe('another sign-in behind the same slot', () => {
  it('drops what was read, seen or asked about the previous one', () => {
    const setup = usageHarness()
    setup.push({
      type: 'ready',
      snapshot: snapshot((value) => {
        Object.assign(value.claude, { systemDefaultEmail: 'cli@example.test' })
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'acct-claude-b',
            rateLimits: claudeReading('acct-claude-b', 20),
            updatedAt: NOW,
            isFetching: false
          },
          {
            accountId: 'claude-system-default',
            rateLimits: claudeReading(null, 50),
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    })
    const before = {
      saved: setup.keyOf('claude', B),
      system: setup.keyOf('claude', 'システム既定'),
      revision: setup.revisionOf('claude')
    }
    expect(setup.row('claude', B)?.reading.groups[0].windows[0].usedPercent).toBe(20)
    // Someone else signs in behind B and System default; the host has no reading of them yet.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        Object.assign(value.claude, { systemDefaultEmail: 'next@example.test' })
        Object.assign(value.claude.accounts[1], { email: 'other@example.test' })
      })
    })
    const saved = setup.row('claude', 'other@example.test')
    const system = setup.row('claude', 'システム既定')
    expect(saved?.key).not.toBe(before.saved)
    expect(system?.key).not.toBe(before.system)
    expect(saved?.reading).toMatchObject({ state: 'unread', groups: [] })
    expect(system?.reading).toMatchObject({ state: 'unread', groups: [] })
    expect(setup.revisionOf('claude')).toBeGreaterThan(before.revision)
    return expect(
      setup.usage.switchUsageAccount('claude', before.saved, setup.revisionOf('claude'))
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
  })

  it('gives the card of another sign-in in use another mark, so its warnings show anew', () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const mark = setup.provider('claude')?.activeMark
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        Object.assign(value.claude.accounts[0], { organizationUuid: 'org-uuid-next' })
      })
    })
    expect(setup.provider('claude')?.activeMark).not.toBe(mark)
    expect(JSON.stringify(setup.states)).not.toContain('org-uuid')
  })
})

describe('a login coming into use', () => {
  it('brings its newest reading along, never an older one from the switch', () => {
    const setup = usageHarness()
    setup.push({
      type: 'ready',
      snapshot: snapshot((value) => {
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'acct-claude-b',
            rateLimits: claudeReading('acct-claude-b', 20, NOW - MINUTE / 2),
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    })
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        value.claude.activeAccountId = 'acct-claude-b'
        Object.assign(value.rateLimits.claude, claudeReading('acct-claude-b', 90, NOW - 3 * MINUTE))
      })
    })
    expect(setup.inUse()).toBe(B)
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(20)
  })

  it('reads its own numbers even where two logins’ marks would once have looked alike', () => {
    const setup = usageHarness()
    const logins = (active: string) => (value: HostUsageSnapshot) => {
      Object.assign(value.claude, {
        accounts: [
          {
            ...value.claude.accounts[0],
            id: 'demo--bvibu0',
            displayName: '一',
            email: 'one@example.test'
          },
          { ...value.claude.accounts[1], id: 'demo-wsj8li', email: 'two@example.test' }
        ],
        activeAccountId: active
      })
    }
    setup.push({
      type: 'ready',
      snapshot: snapshot((value) => {
        logins('demo--bvibu0')(value)
        Object.assign(value.rateLimits.claude, claudeReading('demo--bvibu0', 3, NOW - MINUTE))
      })
    })
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        logins('demo-wsj8li')(value)
        Object.assign(value.rateLimits.claude, claudeReading('demo-wsj8li', 66, NOW - MINUTE - 1))
      })
    })
    expect(setup.inUse()).toBe('two@example.test')
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(66)
  })
})

describe('keys', () => {
  it('never name a login of another adapter, nor of a stream opened again', async () => {
    const first = usageHarness()
    const second = usageHarness()
    first.push({ type: 'ready', snapshot: snapshot() })
    second.push({
      type: 'ready',
      snapshot: snapshot((value) => {
        value.claude.accounts[1].id = 'acct-claude-other'
      })
    })
    const foreign = first.keyOf('claude', B)
    expect(second.keyOf('claude', B)).not.toBe(foreign)
    await expect(
      second.usage.switchUsageAccount('claude', foreign, second.revisionOf('claude'))
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    // The stream closes with the screen and opens again on the same connection.
    const old = { key: first.keyOf('claude', B), revision: first.revisionOf('claude') }
    first.stop()
    first.usage.subscribeUsage((state) => first.states.push(state))
    first.push({ type: 'ready', snapshot: snapshot() })
    expect(first.keyOf('claude', B)).not.toBe(old.key)
    await expect(
      first.usage.switchUsageAccount('claude', old.key, first.revisionOf('claude'))
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect([...first.sent(), ...second.sent()]).toEqual([])
  })
})

describe('a frame PodChat couldn’t take', () => {
  it('holds every switch and withdraws every question until the host’s roster is read again', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
    const asked = { key: setup.keyOf('claude', B), revision: setup.revisionOf('claude') }
    setup.push({ type: 'usageDelta', rosterRevision: 7, updates: [] })
    expect(setup.accounts('claude')?.held).toBe(true)
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.revisionOf('claude')).toBeGreaterThan(asked.revision)
    await expect(
      setup.usage.switchUsageAccount('claude', asked.key, setup.revisionOf('claude'))
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    // The stand-in read brings the host's roster back: switching is possible again.
    expect(setup.sent()).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    setup.pending[0].reply(snapshot())
    await settle()
    expect(setup.accounts('claude')?.held).toBe(false)
    expect(setup.last().live).toBe(true)
    void setup.switchTo('claude', B)
    expect(setup.sentOf('accounts.selectClaude')).toEqual([
      ['accounts.selectClaude', { accountId: 'acct-claude-b' }]
    ])
  })

  it('names no target for a null one: nothing to compare or switch there', async () => {
    const rpc = deferredRpcClient()
    const usage = createRpcPodChatUsage(rpc.client)
    const states: PodUsageState[] = []
    usage.subscribeUsage((state) => states.push(state))
    const nullTarget = snapshot()
    Object.assign(nullTarget.rateLimits, { claudeTarget: null })
    // The official decoder refuses it whole; PodChat's own read fails Claude alone.
    rpc.streams[0].push({ type: 'ready', snapshot: nullTarget })
    expect(states.at(-1)?.usage).toBeNull()
    expect(rpc.pending.map(({ method }) => method)).toEqual(['accounts.list'])
    rpc.pending[0].reply(nullTarget)
    await settle()
    const claude = states.at(-1)?.usage?.providers[0]
    expect(claude?.state).toBe('failed')
    expect(claude?.accounts ?? null).toBeNull()
    expect(states.at(-1)?.usage?.providers[1]).toMatchObject({ state: 'ready' })
  })
})
