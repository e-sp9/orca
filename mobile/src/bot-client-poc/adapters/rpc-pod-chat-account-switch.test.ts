import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageProviderId,
  type PodUsageState
} from '../core/pod-usage-model'
import { POD_USAGE_STALE_READ_GAP_MS, createRpcPodChatUsage } from './rpc-pod-chat-usage'
import {
  MINUTE,
  POD_USAGE_SECRETS,
  deferredRpcClient,
  hostUsageSnapshot,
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

/** The host with Claude on one of its two saved accounts (the other one's last reading cached). */
function claudeOn(
  id: 'acct-claude-a' | 'acct-claude-b',
  bend?: (value: HostUsageSnapshot) => void
) {
  return snapshot((value) => {
    if (id === 'acct-claude-b') {
      const previous = {
        ...value.rateLimits.claude,
        usageMetadata: { readingAccount: host('acct-claude-a') }
      }
      value.claude.activeAccountId = id
      Object.assign(value.rateLimits.claude, {
        session: {
          usedPercent: 44,
          windowMinutes: 300,
          resetsAt: NOW + 60 * MINUTE,
          resetDescription: null
        },
        usageMetadata: { readingAccount: host(id) }
      })
      value.rateLimits.inactiveClaudeAccounts = [
        { accountId: 'acct-claude-a', rateLimits: previous, updatedAt: NOW, isFetching: false }
      ]
    }
    bend?.(value)
  })
}

const SELECTED_B = {
  accounts: [{ id: 'acct-claude-a' }, { id: 'acct-claude-b' }],
  activeAccountId: 'acct-claude-b',
  activeAccountIdsByRuntime: { host: 'acct-claude-b', wsl: {} }
}

function setUp(capabilities?: readonly string[]) {
  const rpc = deferredRpcClient()
  const usage = createRpcPodChatUsage(rpc.client, () => capabilities ?? [])
  const states: PodUsageState[] = []
  usage.subscribeUsage((state) => states.push(state))
  const last = () => states.at(-1) ?? POD_USAGE_EMPTY_STATE
  const provider = (id: PodUsageProviderId) =>
    last().usage?.providers.find((each) => each.id === id)
  const keyOf = (id: PodUsageProviderId, name: string) =>
    provider(id)?.accounts?.list.find((account) => account.name === name)?.key ?? 'missing'
  const inUse = (id: PodUsageProviderId = 'claude') =>
    provider(id)?.accounts?.list.find((account) => account.active)?.name
  const push = (payload: unknown) => rpc.streams.at(-1)?.push(payload)
  const sent = () => rpc.pending.map(({ method, params }) => [method, params])
  return { ...rpc, usage, states, last, provider, keyOf, inUse, push, sent }
}

describe('a switch', () => {
  it('is one typed accounts.selectClaude, and moves 使用中 only once the host shows it', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const key = setup.keyOf('claude', 'person@example.test')
    const outcome = setup.usage.switchUsageAccount('claude', key)
    expect(setup.sent()).toEqual([['accounts.selectClaude', { accountId: 'acct-claude-b' }]])
    expect(setup.last().switching).toEqual({ provider: 'claude', accountKey: key })
    expect(setup.inUse()).toBe('Person')
    // One at a time, and never beside 今すぐ更新.
    await expect(setup.usage.switchUsageAccount('claude', key)).resolves.toEqual({
      status: 'failed',
      reason: 'busy'
    })
    await expect(setup.usage.refreshUsage()).resolves.toEqual({ status: 'failed', reason: 'busy' })
    expect(setup.pending).toHaveLength(1)

    setup.pending[0].reply(SELECTED_B)
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    expect(setup.inUse()).toBe('Person')
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.inUse()).toBe('person@example.test')
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(44)
    expect(setup.last().switching).toBeNull()
  })

  it('goes through accounts.selectCodex for ChatGPT, System default as null', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const outcome = setup.usage.switchUsageAccount(
      'chatgpt',
      setup.keyOf('chatgpt', 'システム既定')
    )
    expect(setup.sent()).toEqual([['accounts.selectCodex', { accountId: null }]])
    setup.pending[0].reply({
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    })
    await settle()
    setup.pending[1].reply(snapshot())
    await expect(outcome).resolves.toEqual({ status: 'ok' })
  })

  it('whose answer never comes is unknown: read back once, never sent again', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.usage.switchUsageAccount(
      'claude',
      setup.keyOf('claude', 'person@example.test')
    )
    setup.pending[0].fail(
      markRpcDeliveryUnknown(new Error('Request timed out: accounts.selectClaude'))
    )
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    // The host did switch: the read shows it, and nothing went twice.
    expect(setup.inUse()).toBe('person@example.test')
    expect(setup.sent().filter(([method]) => method === 'accounts.selectClaude')).toHaveLength(1)
  })

  it('refused by the host is said in PodChat’s words, its own text kept away', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const key = setup.keyOf('claude', 'person@example.test')
    const refused = setup.usage.switchUsageAccount('claude', key)
    setup.pending[0].refuse('forbidden', 'That Claude account needs to sign in again.')
    await expect(refused).resolves.toEqual({ status: 'failed', reason: 'refused' })
    const old = setup.usage.switchUsageAccount('claude', key)
    setup.pending[1].refuse('method_not_found', 'Unknown method accounts.selectClaude')
    await expect(old).resolves.toEqual({ status: 'failed', reason: 'unsupported' })
    expect(JSON.stringify(setup.states)).not.toMatch(/sign in again|Unknown method/)
    expect(setup.inUse()).toBe('Person')
  })

  it('sends nothing offline, off the live stream, for a key it never gave or gave another connection', async () => {
    const setup = setUp()
    setup.push({
      type: 'ready',
      snapshot: claudeOn('acct-claude-a', (value) => {
        Object.assign(value.claude.accounts[1], { needsSignIn: true })
      })
    })
    const key = setup.keyOf('claude', 'person@example.test')
    await expect(setup.usage.switchUsageAccount('claude', key)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    await expect(setup.usage.switchUsageAccount('claude', 'login-999')).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    const system = setup.keyOf('claude', 'システム既定')
    setup.link.state = 'disconnected'
    await expect(setup.usage.switchUsageAccount('claude', system)).resolves.toEqual({
      status: 'failed',
      reason: 'offline'
    })
    setup.link.state = 'connected'
    setup.link.generation += 1
    await expect(setup.usage.switchUsageAccount('claude', system)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    setup.push({ type: 'error' })
    await expect(setup.usage.switchUsageAccount('claude', system)).resolves.toEqual({
      status: 'failed',
      reason: 'offline'
    })
    expect(setup.sent().filter(([method]) => method !== 'accounts.list')).toEqual([])
  })
})

describe('a late accounts.list', () => {
  it('asked before a switch never moves 使用中 back', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    setup.usage.readStaleUsage()
    expect(setup.sent()).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    const outcome = setup.usage.switchUsageAccount(
      'claude',
      setup.keyOf('claude', 'person@example.test')
    )
    setup.pending[1].reply(SELECTED_B)
    await settle()
    setup.pending[2].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    setup.pending[0].reply(claudeOn('acct-claude-a'))
    await settle()
    expect(setup.inUse()).toBe('person@example.test')
  })

  it('never undoes a switch made on the PC that the stream delivered meanwhile', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    setup.usage.readStaleUsage()
    setup.push({ type: 'snapshot', snapshot: claudeOn('acct-claude-b') })
    expect(setup.inUse()).toBe('person@example.test')
    setup.pending[0].reply(claudeOn('acct-claude-a'))
    await settle()
    expect(setup.inUse()).toBe('person@example.test')
  })
})

describe('each login’s reading', () => {
  it('keeps another login’s newer numbers when the card’s own reading is kept as newer', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const refresh = setup.usage.refreshUsage()
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.claude.updatedAt = NOW
      })
    )
    await refresh
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'acct-claude-b',
            rateLimits: {
              ...value.rateLimits.claude,
              session: {
                usedPercent: 20,
                windowMinutes: 300,
                resetsAt: NOW + 60 * MINUTE,
                resetDescription: null
              },
              updatedAt: NOW - MINUTE / 2,
              usageMetadata: { readingAccount: host('acct-claude-b') }
            },
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    })
    const claude = setup.provider('claude')
    expect(claude?.updatedAt).toBe(NOW)
    const other = claude?.accounts?.list.find((account) => account.name === 'person@example.test')
    expect(other?.reading.groups[0].windows[0].usedPercent).toBe(20)
  })
})

describe('the read when the sheet opens', () => {
  it('goes once without forcing, and not again within a minute', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    setup.usage.readStaleUsage()
    setup.usage.readStaleUsage()
    expect(setup.sent()).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    setup.pending[0].reply(claudeOn('acct-claude-a'))
    await settle()
    setup.usage.readStaleUsage()
    expect(setup.pending).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(POD_USAGE_STALE_READ_GAP_MS)
    setup.usage.readStaleUsage()
    expect(setup.pending).toHaveLength(2)
  })
})

describe('Gemini’s saved Google logins', () => {
  const twoLogins = (value: HostUsageSnapshot) => {
    Object.assign(value.rateLimits, {
      antigravityAccounts: [
        {
          accountId: 'ag-account-55',
          email: 'person@example.test',
          active: true,
          selected: true,
          rateLimits: null
        },
        {
          accountId: 'ag-account-66',
          email: 'second@example.test',
          active: false,
          selected: false,
          rateLimits: null
        }
      ]
    })
  }
  const listed = (active: string) => ({
    accounts: [
      { id: 'ag-account-55', email: 'person@example.test' },
      { id: 'ag-account-66', email: 'second@example.test' }
    ],
    activeAccountId: active,
    selectedAccountId: active,
    currentAccount: null
  })
  const BOTH = [
    ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
    PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
  ]

  it('are listed on a host that takes a phone’s switch, and switched through accounts.antigravitySelect', async () => {
    const setup = setUp(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    expect(setup.sent()).toEqual([['accounts.antigravityList', { runtime: 'host' }]])
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    expect(setup.provider('gemini')?.accounts?.switchable).toBe(true)
    expect(setup.inUse('gemini')).toBe('person@example.test')
    const outcome = setup.usage.switchUsageAccount(
      'gemini',
      setup.keyOf('gemini', 'second@example.test')
    )
    expect(setup.sent()[1]).toEqual([
      'accounts.antigravitySelect',
      { target: { runtime: 'host' }, accountId: 'ag-account-66' }
    ])
    setup.pending[1].reply(listed('ag-account-66'))
    await settle()
    expect(setup.sent()[2]).toEqual(['accounts.antigravityList', { runtime: 'host' }])
    setup.pending[2].reply(listed('ag-account-66'))
    await settle()
    expect(setup.sent()[3]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[3].reply(snapshot(twoLogins))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
  })

  it('keep the plain card on a host that can’t say them to a phone', () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    expect(setup.pending).toHaveLength(0)
    expect(setup.provider('gemini')?.accounts).toBeNull()
  })
})

it('keeps no host id, home folder or host wording in anything it delivered', async () => {
  const setup = setUp()
  setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
  const outcome = setup.usage.switchUsageAccount(
    'claude',
    setup.keyOf('claude', 'person@example.test')
  )
  setup.pending[0].reply(SELECTED_B)
  await settle()
  setup.pending[1].reply(claudeOn('acct-claude-b'))
  await outcome
  const delivered = JSON.stringify(setup.states)
  for (const secret of POD_USAGE_SECRETS) {
    expect(delivered).not.toContain(secret)
  }
  expect(delivered).not.toMatch(/orca|codex|antigravity/i)
})
