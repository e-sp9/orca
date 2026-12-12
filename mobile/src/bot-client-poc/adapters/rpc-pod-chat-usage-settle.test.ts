// What a snapshot, a read and a stream opened again settle, from the Round 4 and 5 reviews' own
// sequences: a snapshot repeating the stream's last roster that takes back a login holds at once,
// a read that settled a disagreement counts only while that same disagreement lasts on that stream
// (and never keeps a list asked since from being held), reads that found it often enough leave it
// held, a stand-in asked on a stream since closed never keeps the stream there is now from its own,
// and 今すぐ更新 asked on a stream since closed is neither said done nor paused, however it ended.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  POD_USAGE_FALLBACK_GAP_MS,
  POD_USAGE_RECHECK_GAP_MS,
  POD_USAGE_RECHECK_LIMIT
} from './rpc-pod-chat-usage'
import {
  HOUR,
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

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** ChatGPT on its saved account, System default signed in or out. */
const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) => {
  Object.assign(value.codex, {
    systemDefault: { hasAuth, authKind: hasAuth ? 'oauth' : 'none', email: 'cli@example.test' }
  })
  Object.assign(value.rateLimits.codex, { usageMetadata: { readingAccount: host('acct-codex-a') } })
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

type Setup = ReturnType<typeof usageHarness>

/** The question asked about ChatGPT's System default now: its key, under the list's revision. */
const askSystem = (setup: Setup) => ({
  key: setup.keyOf('chatgpt', SYSTEM),
  revision: setup.revisionOf('chatgpt')
})

/** The latest request waiting for its answer. */
const lastAsked = (setup: Setup) => {
  const request = setup.pending.at(-1)
  if (!request) {
    throw new Error('nothing asked')
  }
  return request
}

/** The stream says System default is signed out, the sheet's own read says signed in, and a usage
 *  update holds ChatGPT until a read asked after it (signed in again) lifts it: that disagreement
 *  settled once. */
async function settledOnce(): Promise<Setup> {
  const setup = usageHarness()
  setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
  setup.usage.readStaleUsage()
  setup.pending[0].reply(snapshot(codexDefault(true)))
  await settle()
  expect(setup.names('chatgpt')).toContain(SYSTEM)
  setup.push(claudeUpdate(9))
  expect(setup.accounts('chatgpt')?.held).toBe(true)
  lastAsked(setup).reply(snapshot(codexDefault(true)))
  await settle()
  expect(setup.accounts('chatgpt')?.held).toBe(false)
  expect(setup.sentOf('accounts.list')).toHaveLength(2)
  return setup
}

/** 今すぐ更新, and before it answers a snapshot (System default signed out, the very roster of the
 *  stream's last frame); the read answers signed in. ChatGPT is held, and nothing may go to System
 *  default. */
async function refreshPastSignOut(setup: Setup, rosterRevision: number) {
  void setup.usage.refreshUsage()
  const read = lastAsked(setup)
  setup.push({ type: 'snapshot', rosterRevision, snapshot: snapshot(codexDefault(false)) })
  read.reply(snapshot(codexDefault(true)))
  await settle()
  expect(setup.accounts('chatgpt')?.held).toBe(true)
  expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
  const question = askSystem(setup)
  await expect(
    setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
  ).resolves.toMatchObject({ status: 'failed' })
  expect(setup.sentOf('accounts.selectCodex')).toEqual([])
}

describe('a snapshot repeating the stream’s last roster', () => {
  it('holds at once where it takes back a login, never passed over because a read just settled the same (Sol B1)', async () => {
    const setup = await settledOnce()
    const question = askSystem(setup)
    // Within the minute, a whole snapshot: System default signed out, as the stream's last frame.
    await vi.advanceTimersByTimeAsync(10_000)
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.list')).toHaveLength(3)
    await expect(
      setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
    ).resolves.toMatchObject({ status: 'failed' })
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    // The read asked after it says signed out: System default goes, nothing went there.
    lastAsked(setup).reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })
})

describe('what a read settled', () => {
  it('is forgotten once whole snapshots move the stream away and back (Astra B1)', async () => {
    const setup = await settledOnce()
    // Whole snapshots: signed in, then signed out again. System default's row goes.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(codexDefault(true)) })
    expect(setup.names('chatgpt')).toContain(SYSTEM)
    setup.push({ type: 'snapshot', rosterRevision: 3, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    await refreshPastSignOut(setup, 4)
  })

  it('is forgotten once the stream opens again (Astra B1)', async () => {
    const setup = await settledOnce()
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    await refreshPastSignOut(setup, 2)
  })

  it('never keeps a list asked since from being held where a frame meanwhile says otherwise (Astra B1)', async () => {
    const setup = await settledOnce()
    // Within the minute: 今すぐ更新, a usage update of the signed-out roster, the list signed in.
    void setup.usage.refreshUsage()
    const read = lastAsked(setup)
    setup.push(claudeUpdate(12))
    read.reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    // The read asked after that frame says signed out: the row goes, nothing was sent there.
    lastAsked(setup).reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('leaves the provider held once reads found it often enough, an hour on too, until the stream moves (Astra B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    setup.usage.readStaleUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    for (let round = 1; round <= POD_USAGE_RECHECK_LIMIT; round += 1) {
      setup.push(claudeUpdate(10 + round))
      expect(setup.accounts('chatgpt')?.held, `round ${round}`).toBe(true)
      lastAsked(setup).reply(snapshot(codexDefault(true)))
      await settle()
      await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
    }
    expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    // An hour on, more of the same updates: still held, nothing asked on its own, nothing sent.
    await vi.advanceTimersByTimeAsync(HOUR)
    setup.push(claudeUpdate(30))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    // 今すぐ更新 answering alike leaves it held too.
    void setup.usage.refreshUsage()
    lastAsked(setup).reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    // Whole snapshots move the stream: signed in, then out; the earlier reads count for nothing.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(codexDefault(true)) })
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    setup.push({ type: 'snapshot', rosterRevision: 3, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
    await refreshPastSignOut(setup, 4)
  })
})

describe('a stand-in asked on a stream since closed', () => {
  it('never keeps the stream there is now from its own stand-in (Sol M3)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    // A usage update of another roster revision: refused, a stand-in asked.
    setup.push(claudeUpdate(9, 7))
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
    // The stream closes and opens again; before its first whole snapshot, a refused update.
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.push(claudeUpdate(10, 1))
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    // The old stand-in answers first: thrown away. The new one brings the lists back.
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
    await vi.advanceTimersByTimeAsync(3 * MINUTE)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
  })

  it('never keeps a frame refused after the new stream’s first one from being read in its place (Astra m1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    setup.push(claudeUpdate(9, 7))
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    setup.push(claudeUpdate(10, 7))
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: false })
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
  })

  it('still follows the new stream’s own pace and count when its own stand-in fails', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    setup.push(claudeUpdate(9, 7))
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.push(claudeUpdate(10, 1))
    setup.pending[1].fail(new Error('socket closed'))
    await settle()
    // The old one ends: the new stream's next waits its minute.
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(POD_USAGE_FALLBACK_GAP_MS)
    expect(setup.sentOf('accounts.list')).toHaveLength(3)
    lastAsked(setup).reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
  })
})

describe('今すぐ更新 asked on a stream since closed', () => {
  it('is not said done, and the stream there is now may be read again at once (Sol m1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
    const first = setup.usage.refreshUsage()
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    setup.pending[0].reply(snapshot())
    await expect(first).resolves.toEqual({ status: 'failed', reason: 'connection-changed' })
    expect(setup.last().refresh).toMatchObject({ running: false, availableAt: null })
    expect(setup.last().refresh.lastResult).not.toBe('ok')
    expect(setup.accounts('claude')?.held).toBe(true)
    // Pressed again on the new stream: asked at once, not paused.
    const second = setup.usage.refreshUsage()
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    setup.pending[1].reply(snapshot())
    await expect(second).resolves.toEqual({ status: 'ok' })
    expect(setup.accounts('claude')?.held).toBe(false)
  })

  it('is not paused when it fails after the stream opened again, unreadable or timed out (Astra R5 m1)', async () => {
    for (const end of ['unreadable', 'timeout'] as const) {
      const fail = (setup: Setup, index: number) => {
        if (end === 'unreadable') {
          setup.pending[index].reply({})
        } else {
          setup.pending[index].fail(new Error('socket closed'))
        }
      }
      // The same failure on the stream it was asked on pauses the next one.
      const same = usageHarness()
      same.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
      const kept = same.usage.refreshUsage()
      fail(same, 0)
      await expect(kept, end).resolves.toEqual({ status: 'failed', reason: end })
      await expect(same.usage.refreshUsage(), end).resolves.toEqual({
        status: 'failed',
        reason: 'cooldown'
      })
      // Asked before the stream opened again and its new first frame: not paused.
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
      const first = setup.usage.refreshUsage()
      setup.stop()
      setup.usage.subscribeUsage((state) => setup.states.push(state))
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot() })
      fail(setup, 0)
      await expect(first, end).resolves.toEqual({
        status: 'failed',
        reason: 'connection-changed'
      })
      expect(setup.last().refresh, end).toMatchObject({ running: false, availableAt: null })
      const second = setup.usage.refreshUsage()
      expect(setup.sentOf('accounts.list'), end).toHaveLength(2)
      setup.pending[1].reply(snapshot())
      await expect(second, end).resolves.toEqual({ status: 'ok' })
    }
  })
})
