// Gemini's saved Google logins where the snapshot leaves an email out, from the Round 4 and 5
// reviews' own sequences: a reading stamped with another email than the host's list names the login
// by is never shown (the card in use, a cached one, nor one shown before the list said so, even
// where that email is one the sheet doesn't show), and the host marking only the selected login
// still says which one new launches put back.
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
const OTHER = 'other@example.test'
const GOOGLE = 'accounts.antigravityList'

/** Two saved Google logins, the first in use and selected. */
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

/** The snapshot names a login with no email. */
const noEmail = (id: string) => (value: HostUsageSnapshot) => {
  const entry = value.rateLimits.antigravityAccounts.find((each) => each.accountId === id)
  if (entry) {
    Object.assign(entry, { email: null })
  }
}

/** Antigravity's card in use at `usedPercent`, stamped with the first login's id and `email`. */
const card = (usedPercent: number, email: string) => (value: HostUsageSnapshot) => {
  const antigravity = value.rateLimits.antigravity
  antigravity.session.usedPercent = usedPercent
  antigravity.buckets[2].usedPercent = usedPercent
  Object.assign(antigravity, {
    usageMetadata: { account: { id: 'ag-account-55', email } }
  })
}

/** The second login's cached reading at `usedPercent`, stamped with its id and `email`. */
const cached = (usedPercent: number, email: string) => (value: HostUsageSnapshot) => {
  const antigravity = hostUsageSnapshot(NOW).rateLimits.antigravity
  const entry = value.rateLimits.antigravityAccounts[1]
  Object.assign(entry, {
    rateLimits: {
      ...antigravity,
      session: { ...antigravity.session, usedPercent },
      buckets: antigravity.buckets.map((each, index) =>
        index === 2 ? { ...each, usedPercent } : each
      ),
      updatedAt: NOW - 2 * MINUTE,
      usageMetadata: { account: { id: 'ag-account-66', email } }
    }
  })
}

/** The host's own list of its Google logins, the second one named by `second`. */
function listed(second: string | null, extra: Record<string, unknown> = {}) {
  return {
    accounts: [
      { id: 'ag-account-55', email: FIRST },
      { id: 'ag-account-66', email: second }
    ],
    activeAccountId: 'ag-account-55',
    selectedAccountId: 'ag-account-55',
    currentAccount: null,
    chatUsesAgy: true,
    ...extra
  }
}

const nth = (setup: ReturnType<typeof usageHarness>, index: number, method: string) => {
  expect(setup.pending[index]?.method, `request ${index}`).toBe(method)
  return setup.pending[index]
}

const shows = (setup: ReturnType<typeof usageHarness>, percent: number) =>
  JSON.stringify(setup.last().usage).includes(`"usedPercent":${percent},`)

describe('a Gemini reading stamped with another email than the host’s list names its login by', () => {
  it('never shows on the card in use, nor stays from before the list said so (Astra M2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(noEmail('ag-account-55'), card(83, OTHER))
    })
    // Before the host's list, nothing says whose email it is: the plain card shows it.
    expect(shows(setup, 83)).toBe(true)
    nth(setup, 0, GOOGLE).reply(listed(SECOND))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
    expect(shows(setup, 83)).toBe(false)
    // The next whole snapshot still leaves the email out: still not shown.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(noEmail('ag-account-55'), card(83, OTHER))
    })
    expect(shows(setup, 83)).toBe(false)
    // Its own email on the stamp: shown.
    setup.push({
      type: 'snapshot',
      rosterRevision: 3,
      snapshot: snapshot(noEmail('ag-account-55'), card(84, FIRST))
    })
    expect(shows(setup, 84)).toBe(true)
  })

  it('never shows as another login’s cached reading (Astra M2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(noEmail('ag-account-66'), cached(87, OTHER))
    })
    nth(setup, 0, GOOGLE).reply(listed(SECOND))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
    expect(setup.row('gemini', SECOND)?.reading.state).toBe('unread')
    expect(shows(setup, 87)).toBe(false)
  })

  it('never stays on a row once the host’s list names the login by another email (Astra M2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(noEmail('ag-account-66'), cached(87, OTHER))
    })
    // The host's list names no email for it either: nothing says the reading is someone else's.
    nth(setup, 0, GOOGLE).reply(listed(null))
    await settle()
    expect(shows(setup, 87)).toBe(true)
    // Read again as the sheet opens: now it names the login.
    await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
    setup.usage.readStaleUsage()
    const asked = setup.pending.filter((request) => request.method === GOOGLE)
    expect(asked).toHaveLength(2)
    asked[1].reply(listed(SECOND))
    await settle()
    expect(setup.names('gemini')).toEqual([FIRST, SECOND])
    expect(shows(setup, 87)).toBe(false)
  })
})

/** An email the sheet doesn't show (it holds an id), naming a login all the same. */
const HIDDEN = 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6@example.test'

/** The host's own list naming the first login by `first` and the second by `second`. */
function listedAs(first: string | null, second: string | null) {
  const list = listed(second)
  list.accounts[0].email = first
  return list
}

/** Gemini's own list read again as the sheet opens, answered with `answer`. */
async function readGoogleAgain(setup: ReturnType<typeof usageHarness>, answer: unknown) {
  await vi.advanceTimersByTimeAsync(POD_GEMINI_LIST_GAP_MS)
  setup.usage.readStaleUsage()
  const asked = setup.pending.filter((request) => request.method === GOOGLE)
  expect(asked).toHaveLength(2)
  asked[1].reply(answer)
  await settle()
}

describe('a Gemini login named by an email the sheet doesn’t show', () => {
  it('never keeps the card in use stamped with another email once the host’s list names it (Astra R5 M2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(noEmail('ag-account-55'), card(83, OTHER))
    })
    // Neither the snapshot nor the host's list names the login in use: nothing says whose it is.
    nth(setup, 0, GOOGLE).reply(listedAs(null, SECOND))
    await settle()
    expect(shows(setup, 83)).toBe(true)
    // The host's list names it now, by an email the sheet doesn't show.
    await readGoogleAgain(setup, listedAs(HIDDEN, SECOND))
    expect(shows(setup, 83)).toBe(false)
    expect(JSON.stringify(setup.states)).not.toContain('f81d4fae')
  })

  it('never keeps another login’s cached reading stamped with another email once the host’s list names it (Astra R5 M2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(noEmail('ag-account-66'), cached(87, OTHER))
    })
    nth(setup, 0, GOOGLE).reply(listed(null))
    await settle()
    expect(shows(setup, 87)).toBe(true)
    await readGoogleAgain(setup, listed(HIDDEN))
    expect(setup.names('gemini')?.[0]).toBe(FIRST)
    expect(shows(setup, 87)).toBe(false)
    expect(JSON.stringify(setup.states)).not.toContain('f81d4fae')
  })
})

describe('the login new launches put back, where the host marks only the selected one', () => {
  it('is said on both rows when the host’s list says another than the snapshot marks (Astra m2)', async () => {
    const setup = usageHarness(BOTH)
    // The snapshot marks the first login selected and leaves the second out.
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot((value) => {
        Reflect.deleteProperty(value.rateLimits.antigravityAccounts[1], 'selected')
      })
    })
    nth(setup, 0, GOOGLE).reply(
      listed(SECOND, { selectedAccountId: 'ag-account-66', restoresSelectionAtLaunch: true })
    )
    await settle()
    expect(setup.row('gemini', FIRST)?.detail).toBe('いまのログイン')
    expect(setup.row('gemini', SECOND)?.detail).toBe('次の起動で使われます')
    expect(setup.sentOf('accounts.antigravitySelect')).toEqual([])
  })

  it('is said on both rows when the snapshot marks only the other one (Astra m2)', async () => {
    const setup = usageHarness(BOTH)
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot((value) => {
        Reflect.deleteProperty(value.rateLimits.antigravityAccounts[0], 'selected')
        Object.assign(value.rateLimits.antigravityAccounts[1], { selected: true })
      })
    })
    nth(setup, 0, GOOGLE).reply(
      listed(SECOND, { selectedAccountId: 'ag-account-66', restoresSelectionAtLaunch: true })
    )
    await settle()
    expect(setup.row('gemini', FIRST)?.detail).toBe('いまのログイン')
    expect(setup.row('gemini', SECOND)?.detail).toBe('次の起動で使われます')
  })
})
