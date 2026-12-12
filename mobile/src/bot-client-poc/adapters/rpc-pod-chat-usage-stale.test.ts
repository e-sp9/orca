// A stream whose roster is older than a list, from the Round 5 review's own sequence (Astra B1):
// on a link that doesn't take usage updates, the host sends each one as a snapshot of the stream's
// last roster, however old, with no roster revision. Neither that, nor a usage update, nor a whole
// snapshot repeating that roster may bring back a login a list since found signed out, in either
// order of the list's answer and the frame; nor may one that signs a login out (Sol R4 B1) be passed
// over because a read just settled the same. Every payload goes through JSON and the official
// decoder, as the host's does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POD_USAGE_RECHECK_GAP_MS, POD_USAGE_RECHECK_LIMIT } from './rpc-pod-chat-usage'
import {
  HOUR,
  MINUTE,
  hostUsageSnapshot,
  usageHarness,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'

const NOW = Date.UTC(2026, 11, 13, 9, 30)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const SYSTEM = 'システム既定'
const B = 'person@example.test'
const SECOND = 'second@example.test'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  // A second saved ChatGPT account, so the list stays with System default gone.
  value.codex.accounts.push({ ...value.codex.accounts[0], id: 'acct-codex-b', email: SECOND })
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** ChatGPT on its saved account; System default signed in, or signed out with no email. */
const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) => {
  Object.assign(value.codex, {
    systemDefault: hasAuth
      ? { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
      : { hasAuth: false, authKind: 'none' }
  })
}

/** Claude's card at `usedPercent`, read a minute on. */
const claudeAt = (usedPercent: number) => (value: HostUsageSnapshot) => {
  const reading = value.rateLimits.claude
  reading.session.usedPercent = usedPercent
  reading.updatedAt = NOW + MINUTE
}

/** How the host sends the stream: its first frame, a whole snapshot of a roster, and an update of
 *  Claude's card over the stream's last roster. */
type Link = {
  ready: (value: HostUsageSnapshot) => unknown
  whole: (value: HostUsageSnapshot, revision: number) => unknown
  update: (usedPercent: number, roster: HostUsageSnapshot) => unknown
}

/** A link that doesn't take usage updates: every frame a snapshot, none with a roster revision. */
const plain: Link = {
  ready: (value) => ({ type: 'ready', subscriptionId: 'accounts-1', snapshot: value }),
  whole: (value) => ({ type: 'snapshot', snapshot: value }),
  update: (usedPercent, roster) => ({
    type: 'snapshot',
    snapshot: { ...roster, rateLimits: { ...roster.rateLimits, ...claudeCard(usedPercent) } }
  })
}

/** A link that takes usage updates: whole snapshots move the revision, updates name it. */
const delta: Link = {
  ready: (value) => ({
    type: 'ready',
    subscriptionId: 'accounts-1',
    rosterRevision: 1,
    snapshot: value
  }),
  whole: (value, revision) => ({ type: 'snapshot', rosterRevision: revision, snapshot: value }),
  update: (usedPercent) => ({
    type: 'usageDelta',
    rosterRevision: 1,
    updates: [
      {
        provider: 'claude',
        accountId: null,
        isFetching: false,
        rateLimits: claudeCard(usedPercent).claude
      }
    ]
  })
}

function claudeCard(usedPercent: number) {
  return { claude: snapshot(claudeAt(usedPercent)).rateLimits.claude }
}

const LINKS = { 'without usage updates': plain, 'with usage updates': delta }

/** The usage adapter over a link: every payload sent through JSON, as the host's are. */
function harness() {
  const setup = usageHarness()
  return {
    ...setup,
    send: (payload: unknown) => setup.push(JSON.parse(JSON.stringify(payload))),
    lastAsked: () => {
      const request = setup.pending.at(-1)
      if (!request) {
        throw new Error('nothing asked')
      }
      return request
    }
  }
}

describe('a frame of the stream’s old roster after a list found System default signed out (Astra R5 B1)', () => {
  for (const [name, link] of Object.entries(LINKS)) {
    for (const order of ['list first', 'list after the frame'] as const) {
      it(`never brings System default back, ${name}, ${order}`, async () => {
        const setup = harness()
        const stale = snapshot(codexDefault(true))
        setup.send(link.ready(stale))
        expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
        // The question the sheet held while System default was listed.
        const before = { key: setup.keyOf('chatgpt', SYSTEM), revision: 0 }
        // The sheet opens: its own read says System default has no login now.
        setup.usage.readStaleUsage()
        const read = setup.lastAsked()
        if (order === 'list first') {
          read.reply(snapshot(codexDefault(false)))
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
        }
        // Claude's card moves; the stream says its roster as the subscription first did.
        setup.send(link.update(19, stale))
        if (order === 'list after the frame') {
          read.reply(snapshot(codexDefault(false)))
          await settle()
        }
        // System default stays gone, the list held, and one read asked after the frame.
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        expect(setup.sentOf('accounts.list')).toHaveLength(2)
        expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
        before.revision = setup.revisionOf('chatgpt')
        await expect(
          setup.usage.switchUsageAccount('chatgpt', before.key, before.revision)
        ).resolves.toMatchObject({ status: 'failed' })
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        // The read asked after it says signed out too: the list comes back without it.
        setup.lastAsked().reply(snapshot(codexDefault(false)))
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        // More of Claude's updates over the old roster: System default never comes back.
        for (const used of [20, 21, 22]) {
          setup.send(link.update(used, stale))
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
        }
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      })
    }
  }

  it('lists System default again only once a read asked after the frame finds it signed in', async () => {
    const setup = harness()
    const stale = snapshot(codexDefault(true))
    setup.send(plain.ready(stale))
    setup.usage.readStaleUsage()
    setup.lastAsked().reply(snapshot(codexDefault(false)))
    await settle()
    setup.send(plain.update(19, stale))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    setup.lastAsked().reply(snapshot(codexDefault(true)))
    await settle()
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
    void setup.switchTo('chatgpt', SYSTEM)
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: null }]
    ])
  })
})

describe('a frame signing System default out again, a read having just settled the same (Sol R4 B1)', () => {
  for (const [name, link] of Object.entries(LINKS)) {
    it(`holds at once and sends nothing there, ${name}`, async () => {
      const setup = harness()
      const signedOut = snapshot(codexDefault(false))
      setup.send(link.ready(signedOut))
      setup.usage.readStaleUsage()
      setup.lastAsked().reply(snapshot(codexDefault(true)))
      await settle()
      expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
      // An update over the stream's signed-out roster holds; a read asked after it lifts it.
      setup.send(link.update(9, signedOut))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      setup.lastAsked().reply(snapshot(codexDefault(true)))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(false)
      const question = { key: setup.keyOf('chatgpt', SYSTEM), revision: 0 }
      question.revision = setup.revisionOf('chatgpt')
      // Within the minute, a whole snapshot saying signed out, the very roster of the last frame.
      await vi.advanceTimersByTimeAsync(10_000)
      setup.send(link.whole(snapshot(codexDefault(false)), 2))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      await expect(
        setup.usage.switchUsageAccount('chatgpt', question.key, question.revision)
      ).resolves.toMatchObject({ status: 'failed' })
      expect(setup.sentOf('accounts.list')).toHaveLength(3)
      setup.lastAsked().reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    })

    it(`stays held once reads found it often enough, an hour on too, ${name} (Astra R4 B1)`, async () => {
      const setup = harness()
      const signedOut = snapshot(codexDefault(false))
      setup.send(link.ready(signedOut))
      setup.usage.readStaleUsage()
      setup.lastAsked().reply(snapshot(codexDefault(true)))
      await settle()
      for (let round = 1; round <= POD_USAGE_RECHECK_LIMIT; round += 1) {
        setup.send(link.update(10 + round, signedOut))
        expect(setup.accounts('chatgpt')?.held, `round ${round}`).toBe(true)
        setup.lastAsked().reply(snapshot(codexDefault(true)))
        await settle()
        await vi.advanceTimersByTimeAsync(POD_USAGE_RECHECK_GAP_MS)
      }
      expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
      await vi.advanceTimersByTimeAsync(HOUR)
      setup.send(link.update(30, signedOut))
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
      expect(setup.sentOf('accounts.list')).toHaveLength(1 + POD_USAGE_RECHECK_LIMIT)
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      // The stream opened again, its first frame signed out once more: the reads count for
      // nothing, and a read answering signed in before an update of that roster is held.
      setup.stop()
      setup.usage.subscribeUsage((state) => setup.states.push(state))
      setup.send(link.ready(signedOut))
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
      void setup.usage.refreshUsage()
      const read = setup.lastAsked()
      setup.send(link.update(31, signedOut))
      read.reply(snapshot(codexDefault(true)))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    })
  }
})
