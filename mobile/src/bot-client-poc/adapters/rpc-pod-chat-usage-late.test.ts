// Answers and frames arriving out of the order the host read them in, from the Round 5e reviews'
// own sequences: a switch's answer finding System default signed out after a frame the rosters
// took since the switch was sent (Astra R5e B1), and a stream's first frame arriving after a list
// asked on that stream found it signed out (Fable R5e m1). Neither lists System default again until
// a read asked after the frame says it is signed in. Every payload goes through JSON and the
// official decoder, as the host's does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hostUsageSnapshot,
  usageHarness,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'

const NOW = Date.UTC(2026, 11, 13, 12, 0)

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
/** ChatGPT's saved account in use at first, and its second one. */
const A = 'person@example.test'
const SECOND = 'second@example.test'

function snapshot(...bends: ((value: HostUsageSnapshot) => void)[]): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  value.codex.accounts.push({ ...value.codex.accounts[0], id: 'acct-codex-b', email: SECOND })
  for (const bend of bends) {
    bend(value)
  }
  return value
}

/** ChatGPT's System default signed in, or signed out with no email. */
const codexDefault = (hasAuth: boolean) => (value: HostUsageSnapshot) => {
  Object.assign(value.codex, {
    systemDefault: hasAuth
      ? { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
      : { hasAuth: false, authKind: 'none' }
  })
}

/** ChatGPT on its second saved account. */
const onSecond = (value: HostUsageSnapshot) => {
  Object.assign(value.codex, {
    activeAccountId: 'acct-codex-b',
    activeAccountIdsByRuntime: { host: 'acct-codex-b', wsl: {} }
  })
  Object.assign(value.rateLimits.codex, { usageMetadata: { readingAccount: host('acct-codex-b') } })
}

/** Claude's saved B renamed on the PC. */
const renamed = (value: HostUsageSnapshot) => {
  Object.assign(value.claude.accounts[1], { displayName: '仕事' })
}

/** How the host sends the stream: its first frame, and a whole snapshot of a roster. */
type Link = {
  ready: (value: HostUsageSnapshot) => unknown
  whole: (value: HostUsageSnapshot, revision: number) => unknown
}

const LINKS: Record<string, Link> = {
  'without usage updates': {
    ready: (value) => ({ type: 'ready', subscriptionId: 'accounts-1', snapshot: value }),
    whole: (value) => ({ type: 'snapshot', snapshot: value })
  },
  'with usage updates': {
    ready: (value) => ({
      type: 'ready',
      subscriptionId: 'accounts-1',
      rosterRevision: 1,
      snapshot: value
    }),
    whole: (value, revision) => ({ type: 'snapshot', rosterRevision: revision, snapshot: value })
  }
}

type Harness = ReturnType<typeof harness>

function harness() {
  const setup = usageHarness()
  const asked = (method: string) => {
    const request = setup.pending.findLast((each) => each.method === method)
    if (!request) {
      throw new Error(`no ${method} asked`)
    }
    return request
  }
  return {
    ...setup,
    send: (payload: unknown) => setup.push(JSON.parse(JSON.stringify(payload))),
    /** The last usage list asked. */
    lastList: () => asked('accounts.list'),
    lastSelect: () => asked('accounts.selectCodex')
  }
}

const TO_SECOND = ['accounts.selectCodex', { accountId: 'acct-codex-b' }]

/** A switch to ChatGPT's second saved account; a whole snapshot naming it in use, System default
 *  signed in still (Claude renamed meanwhile), arrives before the host's answer, which finds System
 *  default signed out. The answer moves nothing, but holds ChatGPT while it is read back. */
async function answerAfterFrame(link: Link) {
  const setup = harness()
  setup.send(link.ready(snapshot(codexDefault(true))))
  expect(setup.names('chatgpt')).toEqual([A, SECOND, SYSTEM])
  const outcome = setup.switchTo('chatgpt', SECOND)
  expect(setup.sentOf('accounts.selectCodex')).toEqual([TO_SECOND])
  setup.send(link.whole(snapshot(codexDefault(true), onSecond, renamed), 2))
  expect(setup.inUse('chatgpt')).toBe(SECOND)
  setup.lastSelect().reply(snapshot(codexDefault(false), onSecond).codex)
  await settle()
  expect(setup.names('chatgpt')).toEqual([SECOND, A, SYSTEM])
  expect(setup.accounts('chatgpt')?.held).toBe(true)
  expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
  return { setup, outcome }
}

const refuse = (setup: Harness) => setup.lastList().refuse('internal_error', 'usage read failed')

describe('a switch’s answer finding System default signed out after a frame taken since it was sent (Astra R5e B1)', () => {
  for (const [name, link] of Object.entries(LINKS)) {
    it(`never lets System default be picked while every read back fails, ${name}`, async () => {
      const { setup, outcome } = await answerAfterFrame(link)
      refuse(setup)
      await settle()
      // Held still: read back once more, and that fails too.
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
      refuse(setup)
      await expect(outcome).resolves.toEqual({ status: 'failed', reason: 'unknown-result' })
      // The read placing the answer, asked once the switch is done, fails as well.
      expect(setup.sentOf('accounts.list')).toHaveLength(3)
      refuse(setup)
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: true, checkFailed: true })
      expect(setup.names('chatgpt')).toEqual([SECOND, A, SYSTEM])
      const asked = setup.pending.length
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toEqual({
        status: 'failed',
        reason: 'gone'
      })
      expect(setup.pending).toHaveLength(asked)
      expect(setup.sentOf('accounts.selectCodex')).toEqual([TO_SECOND])
    })

    it(`is settled by the read back that finds System default signed out, ${name}`, async () => {
      const { setup, outcome } = await answerAfterFrame(link)
      setup.lastList().reply(snapshot(codexDefault(false), onSecond, renamed))
      await expect(outcome).resolves.toEqual({ status: 'ok' })
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([SECOND, A])
      expect(setup.sentOf('accounts.list')).toHaveLength(1)
      await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toEqual({
        status: 'failed',
        reason: 'gone'
      })
      expect(setup.sentOf('accounts.selectCodex')).toEqual([TO_SECOND])
    })

    it(`lets System default be picked once the read back finds it signed in, ${name}`, async () => {
      const { setup, outcome } = await answerAfterFrame(link)
      const signedIn = snapshot(codexDefault(true), onSecond, renamed)
      setup.lastList().reply(signedIn)
      await expect(outcome).resolves.toEqual({ status: 'ok' })
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([SECOND, A, SYSTEM])
      void setup.switchTo('chatgpt', SYSTEM)
      setup.answerReadFirst(signedIn)
      await settle()
      expect(setup.sentOf('accounts.selectCodex')).toEqual([
        TO_SECOND,
        ['accounts.selectCodex', { accountId: null }]
      ])
    })
  }
})

/** How a list is asked before the stream's first frame: the sheet's own read, or 今すぐ更新. */
const READS: Record<string, (setup: Harness) => void> = {
  'the sheet’s read': (setup) => {
    setup.usage.readStaleUsage()
  },
  今すぐ更新: (setup) => {
    void setup.usage.refreshUsage()
  }
}

/** The stream opened again (or, `first`, the first one), and a list asked on it answers before
 *  its first frame, finding System default `hasAuth`. */
async function listBeforeFirstFrame(
  link: Link,
  read: (setup: Harness) => void,
  hasAuth: boolean,
  first = false
) {
  const setup = harness()
  if (!first) {
    setup.send(link.ready(snapshot(codexDefault(true))))
    // The app goes to the background and comes back: the stream opens again.
    setup.stop()
    setup.usage.subscribeUsage((state) => setup.states.push(state))
    expect(setup.accounts('chatgpt')?.held).toBe(true)
  }
  read(setup)
  expect(setup.sentOf('accounts.list')).toHaveLength(1)
  setup.lastList().reply(snapshot(codexDefault(hasAuth)))
  await settle()
  expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
  expect(setup.names('chatgpt')).toEqual(hasAuth ? [A, SECOND, SYSTEM] : [A, SECOND])
  return setup
}

describe('a stream’s first frame arriving after a list asked on that stream found System default signed out (Fable R5e m1)', () => {
  const cases = [
    ...Object.entries(READS).map(([read, ask]) => ({ read, ask, first: false })),
    { read: '今すぐ更新 on the first stream', ask: READS['今すぐ更新'], first: true }
  ]
  for (const { read, ask, first } of cases) {
    for (const [name, link] of Object.entries(LINKS)) {
      it(`never lists System default again from that frame, ${read}, ${name}`, async () => {
        const setup = await listBeforeFirstFrame(link, ask, false, first)
        // The stream's first frame, read before System default signed out, arrives late.
        setup.send(link.ready(snapshot(codexDefault(true))))
        expect(setup.names('chatgpt')).toEqual([A, SECOND])
        expect(setup.accounts('chatgpt')?.held).toBe(true)
        await expect(setup.switchTo('chatgpt', SYSTEM)).resolves.toMatchObject({
          status: 'failed'
        })
        // A read asked after that frame decides: signed out still, held no more.
        expect(setup.sentOf('accounts.list')).toHaveLength(2)
        expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
        setup.lastList().reply(snapshot(codexDefault(false)))
        await settle()
        expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
        expect(setup.names('chatgpt')).toEqual([A, SECOND])
        expect(setup.sentOf('accounts.selectCodex')).toEqual([])
      })
    }
  }

  for (const [name, link] of Object.entries(LINKS)) {
    it(`lists System default again once the read after that frame finds it signed in, ${name}`, async () => {
      const setup = await listBeforeFirstFrame(link, READS['the sheet’s read'], false)
      const signedIn = snapshot(codexDefault(true))
      setup.send(link.ready(signedIn))
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      setup.lastList().reply(signedIn)
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([A, SECOND, SYSTEM])
      void setup.switchTo('chatgpt', SYSTEM)
      setup.answerReadFirst(signedIn)
      await settle()
      expect(setup.sentOf('accounts.selectCodex')).toEqual([
        ['accounts.selectCodex', { accountId: null }]
      ])
    })

    it(`takes that frame where it takes back nothing the list lets one switch to, ${name}`, async () => {
      for (const listed of [false, true]) {
        const setup = await listBeforeFirstFrame(link, READS['the sheet’s read'], listed)
        // The frame finds System default signed out: taken at once, nothing more asked.
        setup.send(link.ready(snapshot(codexDefault(false))))
        expect(setup.accounts('chatgpt'), String(listed)).toMatchObject({ held: false })
        expect(setup.names('chatgpt'), String(listed)).toEqual([A, SECOND])
        expect(setup.sentOf('accounts.list'), String(listed)).toHaveLength(1)
      }
    })

    it(`holds where the frame comes first and the list asked before it finds System default signed out, ${name}`, async () => {
      const setup = harness()
      setup.send(link.ready(snapshot(codexDefault(true))))
      setup.stop()
      setup.usage.subscribeUsage((state) => setup.states.push(state))
      setup.usage.readStaleUsage()
      const read = setup.lastList()
      setup.send(link.ready(snapshot(codexDefault(true))))
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      read.reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.accounts('chatgpt')?.held).toBe(true)
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
      setup.lastList().reply(snapshot(codexDefault(false)))
      await settle()
      expect(setup.accounts('chatgpt')).toMatchObject({ held: false })
      expect(setup.names('chatgpt')).toEqual([A, SECOND])
      expect(setup.sentOf('accounts.selectCodex')).toEqual([])
    })
  }
})
