// A stream whose roster is older than a list, from the Round 5 review's own sequence (Astra B1):
// on a link that doesn't take usage updates, the host sends each one as a snapshot of the stream's
// last roster, however old, with no roster revision. Neither that, nor a usage update, nor a whole
// snapshot repeating that roster may bring back a login a list since found signed out, in either
// order of the list's answer and the frame; nor may one that signs a login out (Sol R4 B1) be passed
// over because a read just settled the same. Nor may a whole snapshot moving another provider's
// roster alone, nor the first frame after one the official decoder refused (Astra R5b B1, Fable
// R5b M1). Nor a whole snapshot moving ChatGPT's own roster, nor the first frame after one PodChat
// couldn't take that matches the roster in force while the list first finding System default
// signed out is still out (Astra R5c B1, Fable R5c m1, m2). Nor, once a list asked before the frame
// in force found it signed out, any frame before a read asked after that frame: the first after one
// the official decoder refused matching the roster in force, or a whole snapshot moving ChatGPT's
// roster once more (Astra R5d B1, Fable R5d m1). Every payload goes through JSON and the official
// decoder, as the host's does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POD_USAGE_RECHECK_GAP_MS, POD_USAGE_RECHECK_LIMIT } from './rpc-pod-chat-usage'
import { PodUsageWireSchema } from './rpc-pod-chat-usage-wire'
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
    setup.answerReadFirst(snapshot(codexDefault(true)))
    await settle()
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

const THIRD = 'third@example.test'

/** ChatGPT's own roster moved on the PC, and the names the sheet then shows, System default aside. */
const CHATGPT_MOVES = {
  'its unused saved account renamed': {
    bend: (value: HostUsageSnapshot) => {
      Object.assign(value.codex.accounts[1], { displayName: RENAMED })
    },
    names: [B, RENAMED]
  },
  'one more account saved': {
    bend: (value: HostUsageSnapshot) => {
      value.codex.accounts.push({ ...value.codex.accounts[0], id: 'acct-codex-c', email: THIRD })
    },
    names: [B, SECOND, THIRD]
  },
  'its other saved account put in use': {
    bend: (value: HostUsageSnapshot) => {
      Object.assign(value.codex, {
        activeAccountId: 'acct-codex-b',
        activeAccountIdsByRuntime: { host: 'acct-codex-b', wsl: {} }
      })
    },
    names: [SECOND, B]
  }
}

describe('a whole snapshot moving ChatGPT’s own roster, read before System default signed out (Astra R5c B1, Fable R5c m2)', () => {
  for (const [moved, { bend, names }] of Object.entries(CHATGPT_MOVES)) {
    for (const [name, link] of Object.entries(LINKS)) {
      for (const order of ['list first', 'list after the snapshot'] as const) {
        it(`never sends a switch to System default, ${moved}, ${name}, ${order}`, async () => {
          const setup = harness()
          setup.send(link.ready(snapshot(codexDefault(true))))
          expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
          const before = { key: setup.keyOf('chatgpt', SYSTEM), revision: 0 }
          // The PC moves ChatGPT's roster and reads it for that news, then waits on the readings;
          // meanwhile System default signs out, and the sheet's read says so.
          const listed = snapshot(codexDefault(false), bend)
          const news = snapshot(codexDefault(true), bend)
          setup.usage.readStaleUsage()
          const read = setup.lastAsked()
          if (order === 'list first') {
            read.reply(listed)
            await settle()
            expect(setup.names('chatgpt')).toEqual(names)
          }
          setup.send(link.whole(news, 2))
          if (order === 'list after the snapshot') {
            read.reply(listed)
            await settle()
          }
          // Held either way, one read asked after the snapshot: the list in force stays where it
          // came first, the snapshot (its System default held) where it came first.
          expect(setup.names('chatgpt')).toEqual(
            order === 'list first' ? names : [...names, SYSTEM]
          )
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
          // The read asked after it says signed out too: System default is gone.
          setup.lastAsked().reply(listed)
          await settle()
          expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
          expect(setup.names('chatgpt')).toEqual(names)
          for (const used of [20, 21]) {
            setup.send(link.update(used, news, 2))
            await settle()
            expect(setup.names('chatgpt')).toEqual(names)
          }
          await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
            status: 'failed'
          })
          expect(setup.sentOf('accounts.selectCodex')).toEqual([])
        })
      }
    }
  }

  for (const [name, link] of Object.entries(LINKS)) {
    it(`lets System default be switched to once a read after the snapshot finds it signed in again, ${name}`, async () => {
      const setup = harness()
      setup.send(link.ready(snapshot(codexDefault(true))))
      setup.usage.readStaleUsage()
      setup.lastAsked().reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
      // Signed in again on the PC, the other saved account renamed: held until a read after it.
      const back = snapshot(
        codexDefault(true),
        CHATGPT_MOVES['its unused saved account renamed'].bend
      )
      setup.send(link.whole(back, 2))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
      setup.lastAsked().reply(back)
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([B, RENAMED, SYSTEM])
      void setup.switchTo('chatgpt', SYSTEM)
      setup.answerReadFirst(back)
      await settle()
      expect(setup.sentOf('accounts.selectCodex')).toEqual([
        ['accounts.selectCodex', { accountId: null }]
      ])
    })
  }
})

/** A frame PodChat couldn't take, over the stream's roster from before System default signed out:
 *  Claude's card at 104%, which the official decoder refuses, or one it hands over that PodChat's
 *  own schema can't read. */
const MISSES = {
  'refused by the official decoder': { used: 104, unreadable: false },
  'unreadable by PodChat’s own schema': { used: 50, unreadable: true }
}

function miss(
  setup: ReturnType<typeof harness>,
  link: Link,
  { used, unreadable }: (typeof MISSES)[keyof typeof MISSES]
) {
  const spy = unreadable
    ? vi
        .spyOn(PodUsageWireSchema, 'safeParse')
        .mockReturnValueOnce(PodUsageWireSchema.safeParse(null))
    : null
  setup.send(link.update(used, snapshot(codexDefault(true))))
  spy?.mockRestore()
}

/** The next frame, ChatGPT's roster as before the sign-out: on a link that doesn't take usage
 *  updates, Claude's card at 19%; on one that does, Claude's B renamed, read before the sign-out (a
 *  whole snapshot, all the decoder takes after one it refused). */
function next(link: Link) {
  return link === plain
    ? plain.update(19, snapshot(codexDefault(true)))
    : delta.whole(snapshot(codexDefault(true), claudeAt(19), renamed), 2)
}

/** What a list read after the sign-out says: Claude's B renamed too where the next frame says so. */
const signedOutOn = (link: Link) =>
  snapshot(codexDefault(false), ...(link === delta ? [renamed] : []))

describe('the first frame after one PodChat couldn’t take, matching the roster in force, before the list first finding System default signed out (Astra R5c B1, Fable R5c m1)', () => {
  for (const [kind, way] of Object.entries(MISSES)) {
    for (const [name, link] of Object.entries(LINKS)) {
      for (const order of ['stand-in first', 'stand-in after the frame'] as const) {
        it(`never sends a switch to System default, ${kind}, ${name}, ${order}`, async () => {
          const setup = harness()
          setup.send(link.ready(snapshot(codexDefault(true))))
          // The sheet's read as it opens finds System default signed in still.
          setup.usage.readStaleUsage()
          setup.lastAsked().reply(snapshot(codexDefault(true)))
          await settle()
          expect(setup.names('chatgpt')).toEqual([B, SECOND, SYSTEM])
          // System default signs out; a frame PodChat can't take: held, a stand-in asked.
          miss(setup, link, way)
          expect(setup.accounts('chatgpt')?.held).toBe(true)
          expect(setup.sentOf('accounts.list')).toHaveLength(2)
          const standIn = setup.lastAsked()
          const signedOut = signedOutOn(link)
          if (order === 'stand-in first') {
            standIn.reply(signedOut)
            await settle()
            expect(setup.names('chatgpt')).toEqual([B, SECOND])
            expect(setup.accounts('chatgpt')?.held).toBe(false)
          }
          const asked = setup.pending.length
          setup.send(next(link))
          if (order === 'stand-in after the frame') {
            // The frame matched the roster in force: the stand-in, asked before it, still counts.
            standIn.reply(signedOut)
            await settle()
          }
          expect(setup.names('chatgpt')).toEqual([B, SECOND])
          expect(setup.accounts('chatgpt')?.held).toBe(true)
          const after = setup.pending.slice(asked)
          expect(after.map((request) => request.method)).toContain('accounts.list')
          await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
            status: 'failed'
          })
          // Every read asked after the frame says signed out too.
          for (const request of after) {
            request.reply(signedOut)
          }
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
    it(`never sends one where 今すぐ更新, out across both frames, first finds it signed out, ${name}`, async () => {
      const setup = harness()
      setup.send(link.ready(snapshot(codexDefault(true))))
      void setup.usage.refreshUsage()
      const refreshed = setup.lastAsked()
      miss(setup, link, MISSES['refused by the official decoder'])
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      const standIn = setup.lastAsked()
      expect(standIn).not.toBe(refreshed)
      const asked = setup.pending.length
      setup.send(next(link))
      const signedOut = signedOutOn(link)
      refreshed.reply(signedOut)
      await settle()
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      const after = setup.pending.slice(asked)
      expect(after.map((request) => request.method)).toContain('accounts.list')
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      for (const request of [standIn, ...after]) {
        request.reply(signedOut)
      }
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([B, SECOND])
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    })
  }
})

/** ChatGPT's unused saved account renamed on the PC. */
const chatgptRenamed = CHATGPT_MOVES['its unused saved account renamed'].bend
const AGAIN = '私用'

/** ChatGPT's roster moved once more after the rename, and the names the sheet then shows, System
 *  default aside. */
const MOVES_AGAIN = {
  'one more account saved': {
    bend: CHATGPT_MOVES['one more account saved'].bend,
    names: [B, RENAMED, THIRD]
  },
  'the renamed account renamed again': {
    bend: (value: HostUsageSnapshot) => {
      Object.assign(value.codex.accounts[1], { displayName: AGAIN })
    },
    names: [B, AGAIN]
  }
}

/** The rename's snapshot, read before System default signed out, comes first; the sheet's list,
 *  asked before it, then finds System default signed out: held, and a read asked after the snapshot
 *  waits for its answer. */
async function renameThenSignedOut(link: Link) {
  const setup = harness()
  setup.send(link.ready(snapshot(codexDefault(true))))
  setup.usage.readStaleUsage()
  const read = setup.lastAsked()
  setup.send(link.whole(snapshot(codexDefault(true), chatgptRenamed), 2))
  read.reply(snapshot(codexDefault(false), chatgptRenamed))
  await settle()
  expect(setup.names('chatgpt')).toEqual([B, RENAMED, SYSTEM])
  expect(setup.accounts('chatgpt')?.held).toBe(true)
  expect(setup.sentOf('accounts.list')).toHaveLength(2)
  expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
  return { setup, recheck: setup.lastAsked() }
}

/** Claude's card at 51%, refused whole by the official decoder, over the rename's roster: on a link
 *  that doesn't take usage updates a snapshot, on one that does an update of revision 2. */
function refusedOverRename(link: Link, bend: (value: HostUsageSnapshot) => void) {
  const refused = snapshot(codexDefault(true), chatgptRenamed, claudeAt(51), bend)
  return link === plain
    ? plain.whole(refused, 0)
    : {
        type: 'usageDelta',
        rosterRevision: 2,
        updates: [
          {
            provider: 'claude',
            accountId: null,
            isFetching: false,
            rateLimits: refused.rateLimits.claude
          }
        ]
      }
}

/** The first frame the decoder hands over after it, Claude at 52%, ChatGPT's roster as the rename's
 *  snapshot said: on a link that does take usage updates, a whole snapshot (all it takes then) with
 *  Claude's B renamed too, read before System default signed out. */
function afterRefusal(link: Link) {
  return link === plain
    ? plain.update(52, snapshot(codexDefault(true), chatgptRenamed))
    : delta.whole(snapshot(codexDefault(true), chatgptRenamed, claudeAt(52), renamed), 3)
}

/** What a list read after the frame says, System default signed in or out. */
const renamedOn = (link: Link, hasAuth: boolean) =>
  snapshot(codexDefault(hasAuth), chatgptRenamed, ...(link === delta ? [renamed] : []))

describe('the first frame after one the official decoder refused, matching the rename’s roster, while the read placing the list is out (Astra R5d B1, Fable R5d m1)', () => {
  for (const [refusal, bend] of Object.entries(REFUSALS)) {
    for (const [name, link] of Object.entries(LINKS)) {
      it(`never sends a switch to System default, ${refusal}, ${name}`, async () => {
        const { setup, recheck } = await renameThenSignedOut(link)
        setup.send(refusedOverRename(link, bend))
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        expect(setup.sentOf('accounts.list')).toHaveLength(3)
        setup.send(afterRefusal(link))
        // The frame matches the roster in force: the hold the refused one left is lifted, the
        // list's is not.
        expect(setup.names('chatgpt')).toEqual([B, RENAMED, SYSTEM])
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        // The read asked after the rename's snapshot says signed out too: System default is gone.
        recheck.reply(renamedOn(link, false))
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([B, RENAMED])
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      })
    }
  }

  for (const [name, link] of Object.entries(LINKS)) {
    for (const hasAuth of [false, true]) {
      it(`lets a login be switched to once that read answers, System default ${hasAuth ? 'signed in' : 'signed out'}, ${name}`, async () => {
        const { setup, recheck } = await renameThenSignedOut(link)
        setup.send(refusedOverRename(link, REFUSALS['Claude at 104%']))
        setup.send(afterRefusal(link))
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        recheck.reply(renamedOn(link, hasAuth))
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual(hasAuth ? [B, RENAMED, SYSTEM] : [B, RENAMED])
        void setup.switchTo('chatgpt', hasAuth ? SYSTEM : RENAMED)
        if (hasAuth) {
          setup.answerReadFirst(renamedOn(link, true))
          await settle()
        }
        expect(setup.sentOf('accounts.selectCodex')).toEqual([
          ['accounts.selectCodex', { accountId: hasAuth ? null : 'acct-codex-b' }]
        ])
      })
    }
  }
})

describe('a whole snapshot moving ChatGPT’s roster once more, System default signed in still, while the read placing the list is out (Fable R5d m1)', () => {
  for (const [moved, { bend, names }] of Object.entries(MOVES_AGAIN)) {
    for (const [name, link] of Object.entries(LINKS)) {
      it(`never sends a switch to System default, ${moved}, ${name}`, async () => {
        const { setup, recheck } = await renameThenSignedOut(link)
        setup.send(link.whole(snapshot(codexDefault(true), chatgptRenamed, bend), 3))
        // The snapshot is in force, its System default held: nothing but a list asked after the
        // rename's snapshot lifts it.
        expect(setup.names('chatgpt')).toEqual([...names, SYSTEM])
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        // The read, asked before this snapshot, says signed out: held still, one asked after it.
        const signedOut = snapshot(codexDefault(false), chatgptRenamed, bend)
        recheck.reply(signedOut)
        await settle()
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        expect(setup.sentOf('accounts.list')).toHaveLength(3)
        expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        setup.lastAsked().reply(signedOut)
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual(names)
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      })
    }
  }

  for (const [name, link] of Object.entries(LINKS)) {
    it(`lets System default be switched to once a read asked after it finds it signed in, ${name}`, async () => {
      const { setup, recheck } = await renameThenSignedOut(link)
      const { bend, names } = MOVES_AGAIN['one more account saved']
      const signedIn = snapshot(codexDefault(true), chatgptRenamed, bend)
      setup.send(link.whole(signedIn, 3))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      // Signed in by the read asked before the snapshot: that read can't lift it.
      recheck.reply(signedIn)
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      expect(setup.sentOf('accounts.list')).toHaveLength(3)
      setup.lastAsked().reply(signedIn)
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([...names, SYSTEM])
      void setup.switchTo('chatgpt', SYSTEM)
      setup.answerReadFirst(signedIn)
      await settle()
      expect(setup.sentOf('accounts.selectCodex')).toEqual([
        ['accounts.selectCodex', { accountId: null }]
      ])
    })
  }
})
