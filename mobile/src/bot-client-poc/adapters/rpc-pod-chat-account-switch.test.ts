import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { POD_USAGE_STALE_READ_GAP_MS } from './rpc-pod-chat-usage'
import {
  MINUTE,
  POD_USAGE_SECRETS,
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

/** The host's answer to a Claude switch: its whole roster, the login switched to in use. */
const selected = (id: 'acct-claude-a' | 'acct-claude-b') => claudeOn(id).claude

const B = 'person@example.test'

describe('a switch', () => {
  it('is one typed accounts.selectClaude; the host’s answer moves 使用中, the read back its numbers', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const key = setup.keyOf('claude', B)
    const outcome = setup.switchTo('claude', B)
    expect(setup.sent()).toEqual([['accounts.selectClaude', { accountId: 'acct-claude-b' }]])
    expect(setup.last().switching).toEqual({ provider: 'claude', accountKey: key })
    expect(setup.inUse()).toBe('Person')
    // One at a time, and never beside 今すぐ更新.
    await expect(setup.switchTo('claude', B)).resolves.toEqual({ status: 'failed', reason: 'busy' })
    await expect(setup.usage.refreshUsage()).resolves.toEqual({ status: 'failed', reason: 'busy' })
    expect(setup.pending).toHaveLength(1)

    setup.pending[0].reply(selected('acct-claude-b'))
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    expect(setup.inUse()).toBe(B)
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.inUse()).toBe(B)
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(44)
    expect(setup.last().switching).toBeNull()
  })

  it('goes through accounts.selectCodex for ChatGPT, System default as null', async () => {
    const setup = usageHarness()
    const signedIn = (value: HostUsageSnapshot) =>
      Object.assign(value.codex, {
        systemDefault: { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
      })
    setup.push({ type: 'ready', snapshot: snapshot(signedIn) })
    const outcome = setup.switchTo('chatgpt', 'システム既定')
    // The host saves System default whoever is signed in there: the list is read first.
    setup.answerReadFirst(snapshot(signedIn))
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.selectCodex', { accountId: null }])
    setup.pending[1].reply({
      ...snapshot(signedIn).codex,
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    })
    await settle()
    expect(setup.inUse('chatgpt')).toBe('システム既定')
    setup.pending[2].reply(
      snapshot((value) => {
        signedIn(value)
        Object.assign(value.codex, {
          activeAccountId: null,
          activeAccountIdsByRuntime: { host: null, wsl: {} }
        })
      })
    )
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.inUse('chatgpt')).toBe('システム既定')
  })

  it('whose answer never comes is unknown: read back once, never sent again', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].fail(
      markRpcDeliveryUnknown(new Error('Request timed out: accounts.selectClaude'))
    )
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    // The host did switch: the read shows it, and nothing went twice.
    expect(setup.inUse()).toBe(B)
    expect(setup.sentOf('accounts.selectClaude')).toHaveLength(1)
  })

  it('refused by the host is read back, said in PodChat’s words, its own text kept away', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const refused = setup.switchTo('claude', B)
    setup.pending[0].refuse('forbidden', 'That Claude account needs to sign in again.')
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[1].reply(claudeOn('acct-claude-a'))
    await expect(refused).resolves.toEqual({ status: 'failed', reason: 'refused' })
    const old = setup.switchTo('claude', B)
    setup.pending[2].refuse('method_not_found', 'Unknown method accounts.selectClaude')
    await expect(old).resolves.toEqual({ status: 'failed', reason: 'unsupported' })
    expect(JSON.stringify(setup.states)).not.toMatch(/sign in again|Unknown method/)
    expect(setup.inUse()).toBe('Person')
  })

  it('refused after the host changed the login is unknown, never 切り替えました nor a plain refusal', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].refuse('internal_error', 'Could not move the running terminals.')
    await settle()
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe(B)
  })

  it('sends nothing offline, off the live stream, for a key it never gave or gave another connection', async () => {
    const setup = usageHarness()
    setup.push({
      type: 'ready',
      snapshot: claudeOn('acct-claude-a', (value) => {
        Object.assign(value.claude.accounts[1], { needsSignIn: true })
      })
    })
    await expect(setup.switchTo('claude', B)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    const revision = setup.revisionOf('claude')
    await expect(setup.usage.switchUsageAccount('claude', 'login-999', revision)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    const system = setup.keyOf('claude', 'システム既定')
    setup.link.state = 'disconnected'
    await expect(setup.usage.switchUsageAccount('claude', system, revision)).resolves.toEqual({
      status: 'failed',
      reason: 'offline'
    })
    setup.link.state = 'connected'
    setup.link.generation += 1
    await expect(setup.usage.switchUsageAccount('claude', system, revision)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    setup.push({ type: 'error' })
    await expect(setup.usage.switchUsageAccount('claude', system, revision)).resolves.toEqual({
      status: 'failed',
      reason: 'offline'
    })
    expect(setup.sent().filter(([method]) => method !== 'accounts.list')).toEqual([])
  })
})

describe('the host’s answer and what the sheet shows', () => {
  it('keeps the login the host confirmed while a usage update of the old roster holds the list, and says done only once a read after it names that login (Astra M1)', async () => {
    for (const after of ['acct-claude-b', 'acct-claude-a'] as const) {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: claudeOn('acct-claude-a') })
      const outcome = setup.switchTo('claude', B)
      setup.pending[0].reply(selected('acct-claude-b'))
      await settle()
      // The stream hasn't caught up yet: a usage update of its old roster, which can't be placed.
      const reading = claudeOn('acct-claude-a').rateLimits.claude
      setup.push({
        type: 'usageDelta',
        rosterRevision: 1,
        updates: [
          {
            provider: 'claude',
            accountId: null,
            isFetching: false,
            rateLimits: { ...reading, updatedAt: reading.updatedAt + MINUTE }
          }
        ]
      })
      expect(setup.inUse()).toBe(B)
      expect(setup.accounts('claude')?.held).toBe(true)
      setup.pending[1].fail(markRpcDeliveryUnknown(new Error('Request timed out')))
      await settle()
      // Still held after the read back: read back once more, asked after that frame.
      expect(setup.sent()[2]).toEqual(['accounts.list', { refreshUsage: false }])
      setup.pending[2].reply(claudeOn(after))
      await expect(outcome, after).resolves.toEqual(
        after === 'acct-claude-b'
          ? { status: 'ok' }
          : { status: 'failed', reason: 'unknown-result' }
      )
      expect(setup.inUse()).toBe(after === 'acct-claude-b' ? B : 'Person')
      expect(setup.accounts('claude')?.held).toBe(false)
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
    }
  })

  it('shows what the read back says when it is newer than the host’s answer, and says unknown', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(selected('acct-claude-b'))
    await settle()
    expect(setup.inUse()).toBe(B)
    // Asked after the answer, the read back says the PC went back to A.
    setup.pending[1].reply(claudeOn('acct-claude-a'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe('Person')
  })

  it('never moves back on a usage update of the stream’s old roster after the switch', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(selected('acct-claude-b'))
    await settle()
    setup.pending[1].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    const claude = claudeOn('acct-claude-a').rateLimits.claude
    setup.push({
      type: 'usageDelta',
      rosterRevision: 1,
      updates: [
        {
          provider: 'claude',
          accountId: null,
          isFetching: false,
          rateLimits: { ...claude, updatedAt: NOW + MINUTE }
        }
      ]
    })
    expect(setup.inUse()).toBe(B)
    expect(setup.provider('claude')?.groups[0].windows[0].usedPercent).toBe(44)
    // The stream says it too, then the PC moves back: that is a change, and it shows.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: claudeOn('acct-claude-b') })
    setup.push({ type: 'snapshot', rosterRevision: 3, snapshot: claudeOn('acct-claude-a') })
    expect(setup.inUse()).toBe('Person')
  })

  it('says unknown when the answer names another login, after reading what the host uses', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.pending[0].reply(selected('acct-claude-a'))
    await settle()
    setup.pending[1].reply(claudeOn('acct-claude-a'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe('Person')
  })

  it('takes no answer that comes on another connection', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const outcome = setup.switchTo('claude', B)
    setup.link.generation += 1
    setup.pending[0].reply(selected('acct-claude-b'))
    await settle()
    // What the host uses is read back on the connection there is now.
    expect(setup.sent()[1]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[1].reply(claudeOn('acct-claude-a'))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse()).toBe('Person')
  })
})

describe('a question asked on ground that changed', () => {
  it('sends nothing once the list moved, even back to where it was (A → C → A)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    const asked = setup.revisionOf('claude')
    const key = setup.keyOf('claude', B)
    setup.push({
      type: 'snapshot',
      snapshot: claudeOn('acct-claude-a', (value) => {
        Object.assign(value.claude, { activeAccountId: null })
      })
    })
    setup.push({ type: 'snapshot', snapshot: claudeOn('acct-claude-a') })
    expect(setup.inUse()).toBe('Person')
    expect(setup.keyOf('claude', B)).toBe(key)
    expect(setup.revisionOf('claude')).toBeGreaterThan(asked)
    await expect(setup.usage.switchUsageAccount('claude', key, asked)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    // Numbers alone move nothing: a question asked now still stands after them.
    const now = setup.revisionOf('claude')
    setup.push({
      type: 'snapshot',
      snapshot: claudeOn('acct-claude-a', (value) => {
        value.rateLimits.claude.session.usedPercent = 9
        value.rateLimits.claude.updatedAt += MINUTE
      })
    })
    expect(setup.revisionOf('claude')).toBe(now)
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
  })

  it('sends nothing to a login removed, or a System default signed out, whatever the times say', async () => {
    const setup = usageHarness()
    const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) =>
      Object.assign(value.codex, {
        systemDefault: { hasAuth, authKind: hasAuth ? 'oauth' : 'none', email: 'cli@example.test' }
      })
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a', codexDefault(true)) })
    const removed = { key: setup.keyOf('claude', B), revision: setup.revisionOf('claude') }
    const signedOut = {
      key: setup.keyOf('chatgpt', 'システム既定'),
      revision: setup.revisionOf('chatgpt')
    }
    // The PC removes B and signs System default out; the readings of this frame are older.
    setup.push({
      type: 'snapshot',
      snapshot: claudeOn('acct-claude-a', (value) => {
        codexDefault(false)(value)
        value.claude.accounts.splice(1, 1)
        value.rateLimits.claude.updatedAt -= 1
        value.rateLimits.codex.updatedAt -= 1
      })
    })
    expect(setup.names('claude')).toEqual(['Person', 'システム既定'])
    expect(setup.accounts('chatgpt')).toBeNull()
    await expect(
      setup.usage.switchUsageAccount('claude', removed.key, removed.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    await expect(
      setup.usage.switchUsageAccount('chatgpt', signedOut.key, signedOut.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sent()).toEqual([])
  })

  it('sends nothing to a login whose merged reading says the PC needs a sign-in first', async () => {
    const setup = usageHarness()
    const signInFailure = {
      ...claudeOn('acct-claude-a').rateLimits.claude,
      status: 'error',
      session: null,
      weekly: null,
      fableWeekly: null,
      updatedAt: NOW - 30_000,
      usageMetadata: { attemptedAccount: host('acct-claude-b'), failureKind: 'missing-credentials' }
    }
    setup.push({
      type: 'ready',
      snapshot: claudeOn('acct-claude-a', (value) => {
        value.rateLimits.inactiveClaudeAccounts = [
          {
            accountId: 'acct-claude-b',
            rateLimits: signInFailure,
            updatedAt: NOW,
            isFetching: false
          }
        ]
      })
    })
    // The next frame leaves B's reading out: the one kept still says so.
    setup.push({ type: 'snapshot', snapshot: claudeOn('acct-claude-a') })
    expect(setup.row('claude', B)?.blocked).toBe('needs-sign-in')
    await expect(setup.switchTo('claude', B)).resolves.toEqual({
      status: 'failed',
      reason: 'needs-sign-in'
    })
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
  })
})

describe('a late accounts.list', () => {
  it('asked before a switch never moves 使用中 back', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    setup.usage.readStaleUsage()
    expect(setup.sent()).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    const outcome = setup.switchTo('claude', B)
    setup.pending[1].reply(selected('acct-claude-b'))
    await settle()
    setup.pending[2].reply(claudeOn('acct-claude-b'))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    setup.pending[0].reply(claudeOn('acct-claude-a'))
    await settle()
    expect(setup.inUse()).toBe(B)
  })

  it('never undoes a switch made on the PC that the stream delivered meanwhile', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
    setup.usage.readStaleUsage()
    setup.push({ type: 'snapshot', snapshot: claudeOn('acct-claude-b') })
    expect(setup.inUse()).toBe(B)
    setup.pending[0].reply(claudeOn('acct-claude-a'))
    await settle()
    expect(setup.inUse()).toBe(B)
  })
})

describe('the read when the sheet opens', () => {
  it('goes once without forcing, and not again within a minute', async () => {
    const setup = usageHarness()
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
  const second = {
    accountId: 'ag-account-66',
    email: 'second@example.test',
    active: false,
    selected: false,
    rateLimits: null
  }
  const twoLogins = (value: HostUsageSnapshot) => {
    Object.assign(value.rateLimits, {
      antigravityAccounts: [...value.rateLimits.antigravityAccounts, { ...second }]
    })
  }
  const listed = (active: string, extra: Record<string, unknown> = { chatUsesAgy: true }) => ({
    accounts: [
      { id: 'ag-account-55', email: 'person@example.test' },
      { id: 'ag-account-66', email: 'second@example.test' }
    ],
    activeAccountId: active,
    selectedAccountId: active,
    currentAccount: null,
    ...extra
  })
  const BOTH = [
    ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
    PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
  ]
  /** The usage list once the host uses (and selected) the second login. */
  const secondInUse = () =>
    snapshot((value) => {
      twoLogins(value)
      Object.assign(value.rateLimits.antigravityAccounts[0], { active: false, selected: false })
      Object.assign(value.rateLimits.antigravityAccounts[1], { active: true, selected: true })
      value.rateLimits.antigravity.usageMetadata.account = {
        id: 'ag-account-66',
        email: 'second@example.test'
      }
    })

  it('are listed, asked again right before a switch, and switched through accounts.antigravitySelect', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    expect(setup.sent()).toEqual([['accounts.antigravityList', { runtime: 'host' }]])
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')?.switchable).toBe(true)
    expect(setup.inUse('gemini')).toBe('person@example.test')
    const outcome = setup.switchTo('gemini', 'second@example.test')
    await settle()
    expect(setup.sent()[1]).toEqual(['accounts.antigravityList', { runtime: 'host' }])
    setup.pending[1].reply(listed('ag-account-55'))
    await settle()
    expect(setup.sent()[2]).toEqual([
      'accounts.antigravitySelect',
      { target: { runtime: 'host' }, accountId: 'ag-account-66' }
    ])
    setup.pending[2].reply(listed('ag-account-66'))
    await settle()
    // The answer moves 使用中 at once; the stream’s roster catches up later.
    expect(setup.inUse('gemini')).toBe('second@example.test')
    expect(setup.sent()[3]).toEqual(['accounts.antigravityList', { runtime: 'host' }])
    setup.pending[3].reply(listed('ag-account-66'))
    await settle()
    expect(setup.sent()[4]).toEqual(['accounts.list', { refreshUsage: false }])
    setup.pending[4].reply(secondInUse())
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.inUse('gemini')).toBe('second@example.test')
  })

  it('keep the plain card on a host that can’t say them to a phone', () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    expect(setup.pending).toHaveLength(0)
    expect(setup.provider('gemini')?.accounts).toBeNull()
  })

  it('compare without a switch unless the host says new chats run on agy', async () => {
    for (const extra of [{}, { chatUsesAgy: false }]) {
      const setup = usageHarness(BOTH)
      setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
      setup.pending[0].reply(listed('ag-account-55', extra))
      await settle()
      expect(setup.accounts('gemini')?.switchable).toBe(false)
      await expect(setup.switchTo('gemini', 'second@example.test')).resolves.toEqual({
        status: 'failed',
        reason: 'unsupported'
      })
      expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
    }
  })

  it('send nothing when the host stopped running chats on agy since the list was read', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    // Asked again right before the switch, the host now runs new chats elsewhere.
    const outcome = setup.switchTo('gemini', 'second@example.test')
    await settle()
    setup.pending[1].reply(listed('ag-account-55', { chatUsesAgy: false }))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.accounts('gemini')?.switchable).toBe(false)
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('send nothing on a connection that no longer takes a phone’s switch', async () => {
    const capabilities = [...BOTH]
    const setup = usageHarness(capabilities)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')?.switchable).toBe(true)
    capabilities.splice(0, 1)
    await expect(setup.switchTo('gemini', 'second@example.test')).resolves.toEqual({
      status: 'failed',
      reason: 'unsupported'
    })
    expect(setup.sent()).toEqual([['accounts.antigravityList', { runtime: 'host' }]])
  })

  it('withdraw a question once the PC selects another login for new launches', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    const asked = setup.revisionOf('gemini')
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        twoLogins(value)
        value.rateLimits.antigravityAccounts[0].selected = false
        Object.assign(value.rateLimits.antigravityAccounts[1], { selected: true })
      })
    })
    expect(setup.revisionOf('gemini')).toBeGreaterThan(asked)
    await expect(
      setup.usage.switchUsageAccount('gemini', setup.keyOf('gemini', 'second@example.test'), asked)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
  })

  it('drop a login the snapshot no longer names, and close the comparison at one', async () => {
    const setup = usageHarness(BOTH)
    const third = { ...second, accountId: 'ag-account-77', email: 'third@example.test' }
    const three = (value: HostUsageSnapshot) => {
      Object.assign(value.rateLimits, {
        antigravityAccounts: [...value.rateLimits.antigravityAccounts, second, third]
      })
    }
    setup.push({ type: 'ready', snapshot: snapshot(three) })
    setup.pending[0].reply({
      ...listed('ag-account-55'),
      accounts: [
        ...listed('ag-account-55').accounts,
        { id: 'ag-account-77', email: 'third@example.test' }
      ]
    })
    await settle()
    const removed = {
      key: setup.keyOf('gemini', 'third@example.test'),
      revision: setup.revisionOf('gemini')
    }
    setup.push({ type: 'snapshot', snapshot: snapshot(twoLogins) })
    expect(setup.names('gemini')).toEqual(['person@example.test', 'second@example.test'])
    await expect(
      setup.usage.switchUsageAccount('gemini', removed.key, removed.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    const left = {
      key: setup.keyOf('gemini', 'second@example.test'),
      revision: setup.revisionOf('gemini')
    }
    setup.push({ type: 'snapshot', snapshot: snapshot() })
    expect(setup.accounts('gemini')).toBeNull()
    await expect(
      setup.usage.switchUsageAccount('gemini', left.key, left.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('take no switch’s answer that comes on another connection', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    const outcome = setup.switchTo('gemini', 'second@example.test')
    await settle()
    setup.pending[1].reply(listed('ag-account-55'))
    await settle()
    setup.link.generation += 1
    setup.pending[2].reply(listed('ag-account-66'))
    await settle()
    expect(setup.inUse('gemini')).toBe('person@example.test')
    // Read back on the connection there is now.
    setup.pending[3].reply(listed('ag-account-55'))
    await settle()
    setup.pending[4].reply(snapshot(twoLogins))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse('gemini')).toBe('person@example.test')
  })

  it('say a refusal after agy’s login was written as unknown', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot(twoLogins) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    const outcome = setup.switchTo('gemini', 'second@example.test')
    await settle()
    setup.pending[1].reply(listed('ag-account-55'))
    await settle()
    setup.pending[2].refuse('internal_error', 'Antigravity terminals could not restart')
    await settle()
    // Read back: the host already uses the second login.
    setup.pending[3].reply(listed('ag-account-66'))
    await settle()
    setup.pending[4].reply(secondInUse())
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse('gemini')).toBe('second@example.test')
    expect(JSON.stringify(setup.states)).not.toMatch(/could not restart/)
  })
})

it('keeps no host id, home folder or host wording in anything it delivered', async () => {
  const setup = usageHarness()
  setup.push({ type: 'ready', snapshot: claudeOn('acct-claude-a') })
  const outcome = setup.switchTo('claude', B)
  setup.pending[0].reply(selected('acct-claude-b'))
  await settle()
  setup.pending[1].reply(claudeOn('acct-claude-b'))
  await outcome
  const delivered = JSON.stringify(setup.states)
  for (const secret of POD_USAGE_SECRETS) {
    expect(delivered).not.toContain(secret)
  }
  expect(delivered).not.toMatch(/orca|codex|antigravity/i)
})
