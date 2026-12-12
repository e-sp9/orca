// Gemini's saved Google logins against the order things happen in, from the Round 3 reviews' own
// sequences: Gemini's own list never says where new chats run nor lifts a hold, a list the rosters
// didn't take never stops it being read again, a card without its owner's stamp never lands under
// another login, and a switch is said done only where the login selected for new launches agrees.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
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

/** The first login still in use, `selected` the one new launches use. */
const firstInUse = (selected: string) => (value: HostUsageSnapshot) => {
  for (const entry of value.rateLimits.antigravityAccounts) {
    Object.assign(entry, { selected: entry.accountId === selected })
  }
}

const unstamped = (value: HostUsageSnapshot) => {
  Reflect.deleteProperty(value.rateLimits.antigravity, 'usageMetadata')
}

/** Antigravity's card at `usedPercent`, taken `later` ms after the fixture's. */
const card = (usedPercent: number, later: number) => (value: HostUsageSnapshot) => {
  const antigravity = value.rateLimits.antigravity
  antigravity.updatedAt += later
  antigravity.session.usedPercent = usedPercent
  antigravity.buckets[2].usedPercent = usedPercent
}

/** New chats run in WSL now, with no saved Google login there. */
const inWsl = (value: HostUsageSnapshot) => {
  Object.assign(value.rateLimits, {
    antigravityTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' },
    antigravityAccounts: []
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

/** Both logins compared, the first in use, and a switch to the second asked. */
async function asked(bend?: (value: HostUsageSnapshot) => void, extra = {}) {
  const setup = usageHarness(BOTH)
  setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(...(bend ? [bend] : [])) })
  nth(setup, 0, GOOGLE).reply(listed('ag-account-55', extra))
  await settle()
  const outcome = setup.switchTo('gemini', SECOND)
  await settle()
  nth(setup, 1, GOOGLE).reply(listed('ag-account-55', extra))
  await settle()
  expect(setup.sent()[2]).toEqual([
    'accounts.antigravitySelect',
    { target: { runtime: 'host' }, accountId: 'ag-account-66' }
  ])
  return { setup, outcome }
}

const shows = (setup: ReturnType<typeof usageHarness>, percent: number) =>
  JSON.stringify(setup.last().usage).includes(`"usedPercent":${percent},`)

const LIST = 'accounts.list'
const GOOGLE = 'accounts.antigravityList'
const SELECT = 'accounts.antigravitySelect'

/** The request asked `index`th, checked to be of `method`. */
const nth = (setup: ReturnType<typeof usageHarness>, index: number, method: string) => {
  expect(setup.pending[index]?.method, `request ${index}`).toBe(method)
  return setup.pending[index]
}

/** The latest request of `method` waiting for its answer. */
const latest = (setup: ReturnType<typeof usageHarness>, method: string) => {
  for (let index = setup.pending.length - 1; index >= 0; index -= 1) {
    if (setup.pending[index].method === method) {
      return setup.pending[index]
    }
  }
  throw new Error(`no ${method} asked`)
}

/** A usage update of Claude's card alone: every other part as the stream's last whole snapshot. */
function claudeUpdate(rosterRevision: number) {
  const reading = hostUsageSnapshot(NOW).rateLimits.claude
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

describe('a card without its owner’s stamp', () => {
  it('never lands under the login switched to from a whole snapshot still naming the one before, which is taken as it is (Sol M1, Sol B1)', async () => {
    const { setup, outcome } = await asked(unstamped)
    nth(setup, 2, SELECT).reply(listed('ag-account-66'))
    await settle()
    expect(setup.inUse('gemini')).toBe(SECOND)
    // A whole snapshot still naming the first login in use, its card a moment newer at 92%: the
    // first login is in use by it, and the card is that login's.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(unstamped, card(92, 1)) })
    expect(setup.inUse('gemini')).toBe(FIRST)
    expect(setup.accounts('gemini')?.held).toBe(false)
    nth(setup, 3, GOOGLE).reply(listed('ag-account-66'))
    await settle()
    nth(setup, 4, LIST).reply(snapshot(secondInUse(), unstamped))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    // The read back, asked after that snapshot, names the second login: the 92% never follows it.
    expect(setup.inUse('gemini')).toBe(SECOND)
    expect(shows(setup, 92)).toBe(false)
  })

  it('never lands there once switched, nor after the read that lifts the hold; nor one stamped with another email (Astra M3)', async () => {
    const { setup, outcome } = await asked((value) => {
      unstamped(value)
      card(83, 0)(value)
    })
    expect(shows(setup, 83)).toBe(true)
    nth(setup, 2, SELECT).reply(listed('ag-account-66'))
    await settle()
    nth(setup, 3, GOOGLE).reply(listed('ag-account-66'))
    await settle()
    nth(setup, 4, LIST).reply(snapshot(secondInUse(), unstamped))
    await expect(outcome).resolves.toEqual({ status: 'ok' })
    expect(setup.provider('gemini')?.groups).toEqual([])
    expect(shows(setup, 83)).toBe(false)
    // A usage update of the stream's old roster (the first login in use, its 83% card): held,
    // never shown.
    setup.push(claudeUpdate(1))
    expect(setup.accounts('gemini')?.held).toBe(true)
    expect(shows(setup, 83)).toBe(false)
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    latest(setup, LIST).reply(snapshot(secondInUse(), unstamped))
    await settle()
    expect(setup.accounts('gemini')?.held).toBe(false)
    expect(shows(setup, 83)).toBe(false)
    expect(setup.provider('gemini')?.groups).toEqual([])
    // Stamped with the second login's id, but another email than the roster's.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(secondInUse(), card(83, 2 * MINUTE), (value) => {
        Object.assign(value.rateLimits.antigravity, {
          usageMetadata: { account: { id: 'ag-account-66', email: 'other@example.test' } }
        })
      })
    })
    expect(setup.inUse('gemini')).toBe(SECOND)
    expect(shows(setup, 83)).toBe(false)
  })
})

describe('Gemini’s own list', () => {
  it('never keeps a list saying new chats run in WSL from being taken, nor lets a switch through (Astra B4)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
    nth(setup, 0, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
    const question = { key: setup.keyOf('gemini', SECOND), revision: setup.revisionOf('gemini') }
    // 21 s on, the sheet opens: its own list is asked, and Gemini's comes at 30 s.
    await vi.advanceTimersByTimeAsync(21_000)
    setup.usage.readStaleUsage()
    expect(setup.sent().at(-1)).toEqual([
      'accounts.list',
      { refreshUsage: false, refreshStaleUsage: true }
    ])
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS - 21_000)
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(2)
    // Gemini's list answers first, then the usage list: new chats run in WSL now.
    nth(setup, 2, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    nth(setup, 1, LIST).reply(snapshot(inWsl))
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    await expect(
      setup.usage.switchUsageAccount('gemini', question.key, question.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('never lifts a hold from a frame PodChat couldn’t take, and its stand-in saying WSL is taken (Astra B4)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
    nth(setup, 0, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    await vi.advanceTimersByTimeAsync(31_000)
    // A usage update of another roster revision: refused, a stand-in asked.
    const reading = hostUsageSnapshot(NOW).rateLimits.claude
    setup.push({
      type: 'usageDelta',
      rosterRevision: 9,
      updates: [{ provider: 'claude', accountId: null, isFetching: false, rateLimits: reading }]
    })
    expect(setup.sent().at(-1)?.[0]).toBe('accounts.list')
    // The sheet opens: Gemini's list is asked, and answers first.
    setup.usage.readStaleUsage()
    expect(setup.sent().at(-1)).toEqual(['accounts.antigravityList', { runtime: 'host' }])
    nth(setup, 2, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')?.held).toBe(true)
    nth(setup, 1, LIST).reply(snapshot(inWsl))
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('never stands in for a roster naming two logins in use (Astra B4)', async () => {
    const setup = usageHarness(BOTH)
    const twoInUse = (value: HostUsageSnapshot) => {
      value.rateLimits.antigravityAccounts[1].active = true
    }
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(twoInUse) })
    nth(setup, 0, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    // Half a minute on, Gemini's list is read again and names one login in use.
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
    setup.usage.readStaleUsage()
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(2)
    latest(setup, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    expect(setup.accounts('gemini')).toBeNull()
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('is asked again by the roster in force, never by a list the rosters didn’t take (Astra M4)', async () => {
    const setup = usageHarness(BOTH)
    // One saved Google login: nothing to compare, the host's list isn't asked.
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: hostUsageSnapshot(NOW) })
    setup.usage.readStaleUsage()
    expect(setup.sentOf('accounts.antigravityList')).toEqual([])
    // A whole snapshot names a second one: the host's list is asked, and fails.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot() })
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(1)
    nth(setup, 1, GOOGLE).fail(new Error('socket closed'))
    await settle()
    // The list asked before that snapshot answers with the one login: not taken.
    nth(setup, 0, LIST).reply(hostUsageSnapshot(NOW))
    await settle()
    // The sheet opens again half a minute on: the host's list is asked again.
    await vi.advanceTimersByTimeAsync(31_000)
    setup.usage.readStaleUsage()
    expect(setup.sentOf('accounts.antigravityList')).toHaveLength(2)
    latest(setup, GOOGLE).reply(listed('ag-account-55'))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
  })
})

describe('a Gemini switch where new launches put the selected login back', () => {
  const RESTORES = { restoresSelectionAtLaunch: true }

  it('is said unknown when the login switched to is in use but no longer selected (Astra M2)', async () => {
    const { setup, outcome } = await asked(undefined, RESTORES)
    nth(setup, 2, SELECT).reply(listed('ag-account-66', RESTORES))
    await settle()
    nth(setup, 3, GOOGLE).reply(
      listed('ag-account-66', { ...RESTORES, selectedAccountId: 'ag-account-55' })
    )
    await settle()
    nth(setup, 4, LIST).reply(snapshot(secondInUse('ag-account-55')))
    await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
    expect(setup.row('gemini', FIRST)?.detail).toBe('次の起動で使われます')
  })

  it('is said refused only when the login selected didn’t move either (Astra M2)', async () => {
    for (const selected of ['ag-account-55', 'ag-account-66'] as const) {
      const { setup, outcome } = await asked()
      nth(setup, 2, SELECT).refuse('internal_error', 'Antigravity terminals could not restart')
      await settle()
      nth(setup, 3, GOOGLE).reply(listed('ag-account-55', { selectedAccountId: selected }))
      await settle()
      nth(setup, 4, LIST).reply(snapshot(firstInUse(selected)))
      await expect(outcome, selected).resolves.toEqual(
        selected === 'ag-account-55'
          ? { status: 'failed', reason: 'refused' }
          : { status: 'failed', reason: 'unknown-result' }
      )
    }
  })
})
