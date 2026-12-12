// A stream whose roster is older than a list, from the Round 5 review's own sequence (Astra B1):
// on a link that doesn't take usage updates, the host sends each one as a snapshot of the stream's
// last roster, however old, with no roster revision. Neither that, nor a usage update, nor a whole
// snapshot repeating that roster may bring back a login a list since found signed out, in either
// order of the list's answer and the frame; nor may one that signs a login out (Sol R4 B1) be passed
// over because a read just settled the same. Nor may a whole snapshot moving another provider's
// roster alone, nor the first frame after one the official decoder refused (Astra R5b B1, Fable
// R5b M1). Every payload goes through JSON and the official decoder, as the host's does.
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

/** Claude's saved B renamed on the PC. */
const RENAMED = '仕事'
const renamed = (value: HostUsageSnapshot) => {
  Object.assign(value.claude.accounts[1], { displayName: RENAMED })
}

/** How the host sends the stream: its first frame, a whole snapshot of a roster, and an update of
 *  Claude's card over the stream's last roster (naming the roster revision it applies to). */
type Link = {
  ready: (value: HostUsageSnapshot) => unknown
  whole: (value: HostUsageSnapshot, revision: number) => unknown
  update: (usedPercent: number, roster: HostUsageSnapshot, revision?: number) => unknown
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
  update: (usedPercent, _roster, revision = 1) => ({
    type: 'usageDelta',
    rosterRevision: revision,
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

/** What makes the official decoder refuse a frame whole: Claude's card over 100%, or its reset
 *  time with a fraction of a millisecond (the host's conversion keeps it; the phone wants whole
 *  milliseconds). */
const REFUSALS = {
  'Claude at 104%': claudeAt(104),
  'a reset time in a fraction of a millisecond': (value: HostUsageSnapshot) => {
    const { session } = value.rateLimits.claude
    session.resetsAt = (session.resetsAt ?? NOW) + 0.5
  }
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

describe('a whole snapshot moving another provider’s roster alone, read before System default signed out (Astra R5b B1)', () => {
  for (const [name, link] of Object.entries(LINKS)) {
    for (const order of ['list first', 'list after the snapshot'] as const) {
      it(`never brings System default back nor lets a read asked before it go, ${name}, ${order}`, async () => {
        const setup = harness()
        const stale = snapshot(codexDefault(true))
        setup.send(link.ready(stale))
        expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
        const before = { key: setup.keyOf('chatgpt', SYSTEM), revision: 0 }
        // The PC renames Claude's B and reads ChatGPT's roster for that news, then waits on the
        // readings; meanwhile System default signs out, and the sheet's read says so.
        const listed = snapshot(codexDefault(false), renamed)
        const news = snapshot(codexDefault(true), renamed)
        setup.usage.readStaleUsage()
        const read = setup.lastAsked()
        if (order === 'list first') {
          read.reply(listed)
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
        }
        // The rename arrives at last, ChatGPT's roster as it was read before the sign-out.
        setup.send(link.whole(news, 2))
        if (order === 'list after the snapshot') {
          read.reply(listed)
          await settle()
        }
        // Claude's rename is taken; ChatGPT stays without System default, held, and one read is
        // asked after the snapshot.
        expect(setup.names('claude')).toEqual(['Person', RENAMED, SYSTEM])
        expect(setup.accounts('claude')?.held).toBe(false)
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
        setup.lastAsked().reply(listed)
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        for (const used of [20, 21]) {
          setup.send(link.update(used, news, 2))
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
})

/** The first frame the official decoder hands over after one it refused, Claude's card at
 *  `usedPercent` over `roster`: on a link that doesn't take usage updates any snapshot (here, an
 *  update over the stream's last roster); on one that does, whole snapshots alone (it drops every
 *  update until one). */
function resume(link: Link, usedPercent: number, roster: HostUsageSnapshot) {
  return link === plain
    ? plain.update(usedPercent, roster)
    : delta.whole(snapshot(codexDefault(true), claudeAt(usedPercent)), 1)
}

describe('the first frame after one the official decoder refused (Astra R5b B1, Fable R5b M1)', () => {
  for (const [refusal, bend] of Object.entries(REFUSALS)) {
    for (const [name, link] of Object.entries(LINKS)) {
      for (const order of ['stand-in first', 'stand-in after the frame'] as const) {
        it(`never brings back System default a list found signed out, ${refusal}, ${name}, ${order}`, async () => {
          const setup = harness()
          const stale = snapshot(codexDefault(true))
          setup.send(link.ready(stale))
          setup.usage.readStaleUsage()
          setup.lastAsked().reply(snapshot(codexDefault(false)))
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
          // Claude's card over the stream's old roster, refused whole: held, a stand-in asked.
          const refused = snapshot(codexDefault(true), bend)
          setup.send(
            link === plain
              ? plain.whole(refused, 0)
              : {
                  type: 'usageDelta',
                  rosterRevision: 1,
                  updates: [
                    {
                      provider: 'claude',
                      accountId: null,
                      isFetching: false,
                      rateLimits: refused.rateLimits.claude
                    }
                  ]
                }
          )
          expect(setup.accounts('chatgpt')?.held).toBe(true)
          expect(setup.sentOf('accounts.list')).toHaveLength(2)
          const standIn = setup.lastAsked()
          if (order === 'stand-in first') {
            standIn.reply(snapshot(codexDefault(false)))
            await settle()
            expect(setup.accounts('chatgpt')?.held).toBe(false)
          }
          // The next frame repeats the stream's old roster, Claude at 19%.
          setup.send(resume(link, 19, stale))
          if (order === 'stand-in after the frame') {
            standIn.reply(snapshot(codexDefault(false)))
            await settle()
          }
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
          expect(setup.accounts('chatgpt')?.held).toBe(true)
          expect(setup.sentOf('accounts.list')).toHaveLength(3)
          expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
          await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
            status: 'failed'
          })
          // The read asked after it says signed out too.
          setup.lastAsked().reply(snapshot(codexDefault(false)))
          await settle()
          expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
          await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
            status: 'failed'
          })
          expect(setup.sentOf('accounts.selectCodex')).toEqual([])
        })
      }
    }
  }

  for (const [name, link] of Object.entries(LINKS)) {
    for (const order of ['stand-in first', 'stand-in after the frame'] as const) {
      it(`never brings it back when the very first frame was refused, ${name}, ${order}`, async () => {
        const setup = harness()
        const stale = snapshot(codexDefault(true))
        setup.send(link.ready(snapshot(codexDefault(true), claudeAt(104))))
        expect(setup.last().usage).toBeNull()
        const standIn = setup.lastAsked()
        if (order === 'stand-in first') {
          standIn.reply(snapshot(codexDefault(false)))
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
          expect(setup.accounts('chatgpt')?.held).toBe(false)
        }
        setup.send(resume(link, 19, stale))
        if (order === 'stand-in after the frame') {
          // Shown, nothing being in force yet, but held until a read.
          expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
          expect(setup.accounts('chatgpt')?.held).toBe(true)
          await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
            status: 'failed'
          })
          standIn.reply(snapshot(codexDefault(false)))
          await settle()
        }
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        expect(setup.sentOf('accounts.list')).toHaveLength(2)
        setup.lastAsked().reply(snapshot(codexDefault(false)))
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([B, SECOND])
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      })
    }
  }

  it('takes the next frame as it is where it matches the roster in force', async () => {
    const setup = harness()
    setup.send(plain.ready(snapshot(codexDefault(false))))
    setup.send(plain.whole(snapshot(codexDefault(false), claudeAt(104)), 0))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
    setup.send(plain.update(19, snapshot(codexDefault(false))))
    expect(setup.accounts('chatgpt')?.held).toBe(false)
    expect(setup.sentOf('accounts.list')).toHaveLength(1)
    void setup.switchTo('chatgpt', SECOND)
    expect(setup.sentOf('accounts.selectCodex')).toEqual([
      ['accounts.selectCodex', { accountId: 'acct-codex-b' }]
    ])
  })
})
