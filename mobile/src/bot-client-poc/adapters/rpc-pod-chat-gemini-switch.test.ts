// Gemini's saved Google logins against the host's own list, from the Round 2 reviews' own
// sequences: the read right before a switch failing or saying something new, a read back that
// disagrees, a reading without its owner's stamp, two lists naming a login by other emails, two
// logins in use at once, and a first read that failed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { POD_GEMINI_LIST_GAP_MS } from './rpc-pod-chat-usage-gemini'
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
const BOTH = [
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
]
const FIRST = 'person@example.test'
const SECOND = 'second@example.test'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  value.rateLimits.antigravityAccounts.push({
    accountId: 'ag-account-66',
    email: SECOND,
    active: false,
    selected: false,
    rateLimits: null
  })
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** The host with agy signed in to the second login (and it selected). */
const secondInUse = (value: HostUsageSnapshot) => {
  Object.assign(value.rateLimits.antigravityAccounts[0], { active: false, selected: false })
  Object.assign(value.rateLimits.antigravityAccounts[1], { active: true, selected: true })
  Object.assign(value.rateLimits.antigravity, {
    usageMetadata: { account: { id: 'ag-account-66', email: SECOND } }
  })
}

/** The host's own list of its Google logins. */
function listed(active: string, extra: Record<string, unknown> = {}) {
  return {
    accounts: [
      { id: 'ag-account-55', email: FIRST },
      { id: 'ag-account-66', email: SECOND }
    ],
    activeAccountId: active,
    selectedAccountId: active,
    currentAccount: null,
    chatUsesAgy: true,
    ...extra
  }
}

/** Both logins compared, the first in use, and a switch to the second asked: what it sent. */
async function asked(bend?: (value: HostUsageSnapshot) => void) {
  const setup = usageHarness(BOTH)
  setup.push({ type: 'ready', snapshot: snapshot(...(bend ? [bend] : [])) })
  setup.pending[0].reply(listed('ag-account-55'))
  await settle()
  expect(setup.accounts('gemini')?.switchable).toBe(true)
  const outcome = setup.switchTo('gemini', SECOND)
  await settle()
  expect(setup.sent()[1]).toEqual(['accounts.antigravityList', { runtime: 'host' }])
  return { setup, outcome }
}

describe('the read right before a switch', () => {
  it('sends no switch when it fails, whatever the way (Sol M1, Astra B4)', async () => {
    const ways = [
      ['lost', 'offline'],
      ['refused', 'refused'],
      ['timed out', 'offline'],
      ['unreadable', 'unsupported'],
      ['another connection', 'gone']
    ] as const
    for (const [way, reason] of ways) {
      const { setup, outcome } = await asked()
      const read = setup.pending[1]
      if (way === 'lost') {
        read.fail(new Error('socket closed'))
      } else if (way === 'refused') {
        read.refuse('internal_error', 'agy could not be read')
      } else if (way === 'timed out') {
        read.fail(markRpcDeliveryUnknown(new Error('Request timed out')))
      } else if (way === 'unreadable') {
        read.reply({ accounts: 'none' })
      } else {
        setup.link.generation += 1
        read.reply(listed('ag-account-55'))
      }
      await expect(outcome, way).resolves.toEqual({ status: 'failed', reason })
      expect(setup.sentOf('accounts.antigravitySelect'), way).toEqual([])
    }
  })

  it('withdraws the question when the login is already in use or selected there (Sol M1, Astra M3)', async () => {
    const inUse = await asked()
    inUse.setup.pending[1].reply(listed('ag-account-66'))
    await expect(inUse.outcome).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(inUse.setup.inUse('gemini')).toBe(SECOND)
    expect(inUse.setup.sentOf('accounts.antigravitySelect')).toEqual([])

    const selected = await asked()
    const revision = selected.setup.revisionOf('gemini')
    selected.setup.pending[1].reply(
      listed('ag-account-55', {
        selectedAccountId: 'ag-account-66',
        restoresSelectionAtLaunch: true
      })
    )
    await expect(selected.outcome).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(selected.setup.revisionOf('gemini')).toBeGreaterThan(revision)
    expect(selected.setup.row('gemini', FIRST)?.detail).toBe('いまのログイン')
    expect(selected.setup.row('gemini', SECOND)?.detail).toBe('次の起動で使われます')
    expect(selected.setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })
})

describe('the read back after a Gemini switch', () => {
  it('says unknown and shows the host’s lists when they disagree with the answer (Astra M3)', async () => {
    const { setup, outcome } = await asked()
    setup.pending[1].reply(listed('ag-account-55'))
    await settle()
    setup.pending[2].reply(listed('ag-account-66'))
    await settle()
    expect(setup.inUse('gemini')).toBe(SECOND)
    // Both reads back still say the first login.
    setup.pending[3].reply(listed('ag-account-55'))
    await settle()
    setup.pending[4].reply(snapshot())
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.inUse('gemini')).toBe(FIRST)
  })

  it('says unknown after a refusal when the two lists disagree, or neither answers (Sol M3, Astra M3)', async () => {
    for (const back of ['disagree', 'refused'] as const) {
      const { setup, outcome } = await asked()
      setup.pending[1].reply(listed('ag-account-55'))
      await settle()
      setup.pending[2].refuse('internal_error', 'Antigravity terminals could not restart')
      await settle()
      if (back === 'disagree') {
        setup.pending[3].reply(listed('ag-account-66'))
        await settle()
        setup.pending[4].reply(snapshot())
      } else {
        setup.pending[3].refuse('internal_error', 'agy could not be read')
        await settle()
        setup.pending[4].refuse('internal_error', 'Accounts are busy.')
      }
      await expect(outcome, back).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    }
  })
})

describe('a Gemini reading without its owner’s stamp', () => {
  it('stays with no login once another comes into use, until a newer reading (Astra M4)', async () => {
    const unstamped = (value: HostUsageSnapshot) => {
      Reflect.deleteProperty(value.rateLimits.antigravity, 'usageMetadata')
    }
    const { setup, outcome } = await asked(unstamped)
    expect(setup.provider('gemini')?.groups[0].windows[0].usedPercent).toBe(6)
    setup.pending[1].reply(listed('ag-account-55'))
    await settle()
    setup.pending[2].reply(listed('ag-account-66'))
    await settle()
    expect(setup.inUse('gemini')).toBe(SECOND)
    expect(setup.provider('gemini')?.groups).toEqual([])
    expect(setup.row('gemini', FIRST)?.reading.groups).toEqual([])
    setup.pending[3].reply(listed('ag-account-66'))
    await settle()
    // The read back brings the same reading without a stamp: still nobody's.
    setup.pending[4].reply(snapshot(secondInUse, unstamped))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.provider('gemini')?.groups).toEqual([])
    expect(JSON.stringify(setup.accounts('gemini'))).not.toContain('"usedPercent":6,')
    // A reading taken after the switch is the login in use's.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot(secondInUse, unstamped, (value) => {
        value.rateLimits.antigravity.updatedAt = NOW + MINUTE
        value.rateLimits.antigravity.buckets[2].usedPercent = 12
      })
    })
    expect(setup.provider('gemini')?.groups[0].windows[0].usedPercent).toBe(12)
    expect(setup.row('gemini', FIRST)?.reading.groups).toEqual([])
  })
})

describe('the host’s list and the snapshot', () => {
  it('compare nothing while they name a login by other emails, and the list is read again (Astra M4)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot() })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
    const renamed = (value: HostUsageSnapshot) => {
      value.rateLimits.antigravityAccounts[1].email = 'renamed@example.test'
    }
    setup.push({ type: 'snapshot', snapshot: snapshot(renamed) })
    expect(setup.accounts('gemini')).toBeNull()
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(2)
    setup.pending[1].reply({
      ...listed('ag-account-55'),
      accounts: [
        { id: 'ag-account-55', email: FIRST },
        { id: 'ag-account-66', email: 'renamed@example.test' }
      ]
    })
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, 'renamed@example.test'])
  })

  it('compare and switch nothing while two logins are in use at once (Astra M4)', async () => {
    const setup = usageHarness(BOTH)
    const twoInUse = (value: HostUsageSnapshot) => {
      value.rateLimits.antigravityAccounts[1].active = true
    }
    setup.push({ type: 'ready', snapshot: snapshot(twoInUse) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    await expect(setup.usage.switchUsageAccount('gemini', 'login-1-1-1', 1)).resolves.toMatchObject(
      { status: 'failed' }
    )
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })
})

describe('an older host whose snapshot says nobody selected', () => {
  const noSelected = (value: HostUsageSnapshot) => {
    for (const entry of value.rateLimits.antigravityAccounts) {
      Reflect.deleteProperty(entry, 'selected')
    }
  }

  it('never holds the list nor reads it again over and over, yet withdraws a question when only the selection moved', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(noSelected) })
    setup.pending[0].reply(listed('ag-account-55'))
    await settle()
    const reading = hostUsageSnapshot(NOW).rateLimits.claude
    setup.push({
      type: 'usageDelta',
      rosterRevision: 1,
      updates: [
        {
          provider: 'claude',
          accountId: null,
          isFetching: false,
          rateLimits: { ...reading, updatedAt: NOW + MINUTE }
        }
      ]
    })
    expect(setup.accounts('gemini')?.held).toBe(false)
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
    expect(setup.sent()).toEqual([['accounts.antigravityList', { runtime: 'host' }]])
    // Right before a switch, the host's list says the second login is now selected.
    const outcome = setup.switchTo('gemini', SECOND)
    await settle()
    setup.pending[1].reply(listed('ag-account-55', { selectedAccountId: 'ag-account-66' }))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })
})

describe('the host’s list not read yet', () => {
  it('is asked again when the sheet opens after a first read failed, with no new frame (Astra M6)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', snapshot: snapshot() })
    setup.pending[0].refuse('internal_error', 'agy could not be read')
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    setup.usage.readStaleUsage()
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(2)
    setup.pending.at(-1)?.reply(listed('ag-account-55'))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
  })

  it('is asked once the host’s capabilities come after the first frame (Astra M6)', async () => {
    const capabilities: string[] = []
    const setup = usageHarness(capabilities)
    setup.push({ type: 'ready', snapshot: snapshot() })
    expect(setup.sentOf('accounts.antigravityList')).toEqual([])
    capabilities.push(...BOTH)
    setup.usage.readStaleUsage()
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(1)
  })
})
