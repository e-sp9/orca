// When a provider is held and what lifts it, from the Round 3 reviews' own sequences: a list asked
// before the hold never lifts it whatever it says, a whole snapshot settles only the rosters it
// moves, a list asked on a stream since closed changes nothing, the same disagreement repeating
// never holds on and on, a frame PodChat couldn't take while its stand-in runs is read again, and a
// held list whose read failed says 今すぐ更新 reads it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  POD_USAGE_FALLBACK_GAP_MS,
  POD_USAGE_RECHECK_GAP_MS,
  POD_USAGE_RECHECK_LIMIT
} from './rpc-pod-chat-usage'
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
const SECOND = 'second@example.test'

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

/** A second saved ChatGPT account, so the list stays with System default gone. */
const secondCodex = (value: HostUsageSnapshot) => {
  value.codex.accounts.push({ ...value.codex.accounts[0], id: 'acct-codex-b', email: SECOND })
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

describe('a list asked before a provider was held', () => {
  it('never lifts the hold, even when it matches the stream’s old roster (Sol B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    // The sheet's own read as it opens: System default is signed out.
    setup.usage.readStaleUsage()
    setup.pending[0].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    // 今すぐ更新, and before it answers a usage update of Claude alone: held, one read asked.
    void setup.usage.refreshUsage()
    setup.push(claudeUpdate(9))
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    // 今すぐ更新 answers signed in again, as the stream's old roster says: still held.
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.names('chatgpt')).toEqual([B, SYSTEM])
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    const question = ask(setup, 'chatgpt', SYSTEM)
    await expect(
      setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    // The read asked after the hold says signed out: System default goes, and nothing went there.
    setup.pending[2].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })
})

describe('a whole snapshot that arrives while a list is out', () => {
  it('settles the rosters it moved alone: the list asked before holds the one it repeated until a read after it (Astra B1, Astra R5b B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    setup.usage.readStaleUsage()
    // A whole snapshot: Claude's B renamed (no usage update does that), ChatGPT unchanged.
    const renamed = (value: HostUsageSnapshot) => {
      Object.assign(value.claude.accounts[1], { displayName: '仕事' })
    }
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(codexDefault(false), renamed)
    })
    // The list asked before it says System default is signed in: Claude stays as the snapshot
    // says, ChatGPT is held and read again.
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.names('claude')).toEqual(['Person', '仕事', SYSTEM])
    expect(setup.accounts('claude')?.held).toBe(false)
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
    // The read asked after the snapshot says signed out: System default goes.
    setup.pending[1].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('holds a provider where a list asked before a frame that can’t be told says otherwise, until a read after it (Astra B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    setup.usage.readStaleUsage()
    // A usage update of Claude alone: the stream still says signed out.
    setup.push(claudeUpdate(9))
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    const question = ask(setup, 'chatgpt', SYSTEM)
    await expect(
      setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
    ).resolves.toEqual({ status: 'failed', reason: 'gone' })
    setup.pending[1].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })
})

describe('a list asked on a stream since closed', () => {
  it('changes nothing once the stream opened again, and nothing is switched until its first frame (Astra B2)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    setup.usage.readStaleUsage()
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
    // The app goes to the background and comes back: the stream closes and opens again.
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    expect(setup.accounts('claude')?.held).toBe(true)
    // The list asked on the closed stream answers first, signed in.
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.accounts('claude')?.held).toBe(true)
    await expect(setup.switchTo('claude', B)).resolves.toMatchObject({ status: 'failed' })
    // The new stream's first frame: signed out, and Claude can be switched again.
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.accounts('claude')?.held).toBe(false)
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    expect(setup.sentOf('accounts.selectClaude')).toEqual([])
  })

  it('is lifted by a list asked on the new stream before its first frame', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', snapshot: snapshot(codexDefault(true)) })
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    void setup.switchTo('chatgpt', SYSTEM)
    setup.answerReadFirst(snapshot(codexDefault(true)))
    await settle()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: null }]
    ])
  })
})

describe('the same disagreement repeating', () => {
  it('never holds the provider on and on where the stream takes back nothing, nor asks a list for each frame; once reads found it often enough, stays held without asking more (Sol M3, Astra R5 B1)', async () => {
    const setup = usageHarness()
    // The stream (its roster as old as the subscription) says System default is signed in; the
    // sheet's own read says it signed out.
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(codexDefault(true), secondCodex)
    })
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(false), secondCodex))
    await settle()
    expect(setup.names('chatgpt')).toEqual([B, SECOND])
    // A usage update of Claude alone holds ChatGPT; one read asked.
    setup.push(claudeUpdate(5))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    // The same update again before that read answers: the read still counts.
    setup.push(claudeUpdate(6))
    setup.pending[1].reply(snapshot(codexDefault(false), secondCodex))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    expect(setup.names('chatgpt')).toEqual([B, SECOND])
    // The same update five times more: neither held nor read again for a while, and System
    // default never comes back.
    for (const used of [7, 8, 9, 10, 11]) {
      setup.push(claudeUpdate(used))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(false)
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
    }
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    // After the pause it is checked again, a few times at most, each answered alike: the last
    // read that finds it leaves the provider held, and none is asked on its own any more.
    for (let round = 1; round < POD_USAGE_RECHECK_LIMIT; round += 1) {
      await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
      setup.push(claudeUpdate(20 + round))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      setup.pending.at(-1)?.reply(snapshot(codexDefault(false), secondCodex))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(round === POD_USAGE_RECHECK_LIMIT - 1)
    }
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    for (const used of [30, 31, 32]) {
      setup.push(claudeUpdate(used))
      await settle()
    }
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toEqual({
      status: 'failed',
      reason: 'gone'
    })
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    // A whole snapshot saying what the reads said ends the disagreement.
    setup.push({
      type: 'snapshot',
      rosterRevision: 2,
      snapshot: snapshot(codexDefault(false), secondCodex)
    })
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
    expect(setup.names('chatgpt')).toEqual([B, SECOND])
  })

  it('is lifted by 今すぐ更新 once reads found it often enough, where the stream takes back nothing, so the saved logins can be switched (Fable R5b m1)', async () => {
    const setup = usageHarness()
    // The stream's old roster says System default is signed in; the reads say it signed out.
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(codexDefault(true), secondCodex)
    })
    setup.usage.readStaleUsage()
    setup.pending[0].reply(snapshot(codexDefault(false), secondCodex))
    await settle()
    for (let round = 1; round <= POD_USAGE_RECHECK_LIMIT; round += 1) {
      setup.push(claudeUpdate(10 + round))
      expect(setup.accounts('chatgpt')?.held, `round ${round}`).toBe(true)
      setup.pending.at(-1)?.reply(snapshot(codexDefault(false), secondCodex))
      await settle()
      await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
    }
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    await expect(setup.switchTo('chatgpt', SECOND)).resolves.toMatchObject({ status: 'failed' })
    // 今すぐ更新, asked by the person, answers alike: lifted, System default still gone.
    const refreshed = setup.usage.refreshUsage()
    setup.pending.at(-1)?.reply(snapshot(codexDefault(false), secondCodex))
    await expect(refreshed).resolves.toEqual({ status: 'ok' })
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
    expect(setup.names('chatgpt')).toEqual([B, SECOND])
    expect(setup.sentOf('accounts.list')).toHaveLength(2 + POD_USAGE_RECHECK_LIMIT)
    // The same frame within the minute holds nothing; after it, held again without a read of its
    // own, until 今すぐ更新 once more.
    setup.push(claudeUpdate(20))
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
    setup.push(claudeUpdate(21))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    expect(setup.sentOf('accounts.list')).toHaveLength(2 + POD_USAGE_RECHECK_LIMIT)
    const again = setup.usage.refreshUsage()
    setup.pending.at(-1)?.reply(snapshot(codexDefault(false), secondCodex))
    await expect(again).resolves.toEqual({ status: 'ok' })
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
    // The other saved login can be switched to.
    void setup.switchTo('chatgpt', SECOND)
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: 'acct-codex-b' }]
    ])
  })

  it('stays held through 今すぐ更新 once reads found it often enough, where the stream takes back a login (Fable R5b m1)', async () => {
    const setup = usageHarness()
    // The stream says System default signed out; the reads say it is signed in.
    setup.push({
      type: 'ready',
      rosterRevision: 1,
      snapshot: snapshot(codexDefault(false), secondCodex)
    })
    setup.usage.readStaleUsage()
    setup.pending[0].reply(snapshot(codexDefault(true), secondCodex))
    await settle()
    for (let round = 1; round <= POD_USAGE_RECHECK_LIMIT; round += 1) {
      setup.push(claudeUpdate(10 + round))
      expect(setup.accounts('chatgpt')?.held, `round ${round}`).toBe(true)
      setup.pending.at(-1)?.reply(snapshot(codexDefault(true), secondCodex))
      await settle()
    }
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
    const refreshed = setup.usage.refreshUsage()
    setup.pending.at(-1)?.reply(snapshot(codexDefault(true), secondCodex))
    await expect(refreshed).resolves.toEqual({ status: 'ok' })
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
    await expect(setup.switchTo('chatgpt', SECOND)).resolves.toMatchObject({ status: 'failed' })
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('holds at once on each frame taking back a login the reads let one switch to, a few reads at most, then stays held (Sol M3, Sol B1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.names('chatgpt')).toEqual([B, SYSTEM])
    // A usage update repeating the stream's signed-out roster: held, one read asked.
    setup.push(claudeUpdate(5))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    // Another arrives while it is out: the read answering signed in can't speak for it.
    setup.push(claudeUpdate(6))
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.list')).toHaveLength(3)
    setup.pending[2].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    // Within the minute, the same roster again: held at once, whatever the reads found.
    setup.push(claudeUpdate(7))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
    setup.pending.at(-1)?.reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
    // An hour on, more of the same: still held, nothing asked on its own, nothing sent.
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    for (const used of [30, 31, 32]) {
      setup.push(claudeUpdate(used))
      await settle()
    }
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
    await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
    // 今すぐ更新 answering alike leaves it held too.
    void setup.usage.refreshUsage()
    setup.pending.at(-1)?.reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    // A whole snapshot saying what the reads said ends the disagreement.
    setup.push({ type: 'snapshot', rosterRevision: 2, snapshot: snapshot(codexDefault(true)) })
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
  })

  for (const moves of ['ChatGPT’s own roster', 'Claude’s roster alone'] as const) {
    it(`after a read settled it, a whole snapshot moving ${moves} (Astra R5b B1)`, async () => {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
      void setup.usage.refreshUsage()
      setup.pending[0].reply(snapshot(codexDefault(true)))
      await settle()
      setup.push(claudeUpdate(5))
      setup.pending[1].reply(snapshot(codexDefault(true)))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(false)
      // A whole snapshot with Claude's B gone, System default signed out.
      setup.push({
        type: 'snapshot',
        rosterRevision: 2,
        snapshot: snapshot(codexDefault(false), (value) => {
          value.claude.accounts.splice(1, 1)
          if (moves === 'ChatGPT’s own roster') {
            secondCodex(value)
          }
        })
      })
      if (moves === 'ChatGPT’s own roster') {
        // ChatGPT's roster moved too: taken as it is.
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        return
      }
      // ChatGPT's repeats the stream's signed-out roster: held at once and read again, whatever
      // was settled, until a read after it says the same.
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
      expect(setup.sentOf('accounts.list')).toHaveLength(3)
      setup.pending[2].reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.accounts('chatgpt')).toBeNull()
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    })
  }
})

describe('a frame PodChat couldn’t take while its stand-in runs', () => {
  it('is followed by another stand-in, at the stand-ins’ pace, that brings the provider back (Sol M4, Astra m1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    // A usage update of another roster revision: refused, and a stand-in asked.
    setup.push(claudeUpdate(9, 7))
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
    // Another one fails before the stand-in answers.
    setup.push(claudeUpdate(10, 8))
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    // Nothing else arrives: the next stand-in comes on its own a minute after the first, the list
    // saying meanwhile that it is being read.
    await vi.advanceTimersByTimeAsync(POD_USAGE_FALLBACK_GAP_MS - 1)
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: false })
    setup.pending[1].reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    void setup.switchTo('chatgpt', SYSTEM)
    setup.answerReadFirst(snapshot(codexDefault(true)))
    await settle()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: null }]
    ])
  })
})

describe('a held list whose read failed', () => {
  it('says 今すぐ更新 reads it, asks nothing on its own, and is read at once when the sheet opens again (Astra m1)', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(false)) })
    void setup.usage.refreshUsage()
    setup.pending[0].reply(snapshot(codexDefault(true)))
    await settle()
    setup.push(claudeUpdate(9))
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: false })
    setup.pending[1].fail(new Error('socket closed'))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    await vi.advanceTimersByTimeAsync(90_000)
    expect(setup.sentOf('accounts.list')).toHaveLength(2)
    // The sheet opens again: one plain list now, however recently the last one was asked.
    setup.usage.readStaleUsage()
    expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: false })
    setup.pending[2].reply(snapshot(codexDefault(false)))
    await settle()
    expect(setup.accounts('chatgpt')).toBeNull()
    expect(setup.sentOf('accounts.selectCodex')).toEqual([])
  })

  it('says so once the stand-ins ran out, until 今すぐ更新 reads it', async () => {
    const setup = usageHarness()
    setup.push({ type: 'ready', rosterRevision: 1, snapshot: snapshot(codexDefault(true)) })
    setup.push(claudeUpdate(9, 7))
    for (let read = 0; read < 3; read += 1) {
      setup.pending.at(-1)?.fail(new Error('socket closed'))
      await settle()
      await vi.advanceTimersByTimeAsync(POD_USAGE_FALLBACK_GAP_MS)
    }
    expect(setup.sentOf('accounts.list')).toHaveLength(3)
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
    void setup.usage.refreshUsage()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: false })
    setup.pending.at(-1)?.reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')).toMatchObject({ held: false, checkFailed: false })
  })
})
