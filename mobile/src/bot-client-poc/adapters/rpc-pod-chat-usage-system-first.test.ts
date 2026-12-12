// A switch to Claude's or ChatGPT's System default, which the host saves without asking whether
// anyone is signed in there: the plain usage list is read right before it is sent, and only where
// that read came on the same connection and stream, itself names someone signed in there, and the
// sheet it moved still allows the switch, is the switch sent. Whatever the sheet showed before
// (System default signed in, by the host's last word), a read that finds nobody there, someone
// else, fails, or comes too late sends nothing. A switch to a saved account, which the host checks
// itself, is sent at once. Claude's host keeps naming System default's email for a few seconds
// after its login is gone, while its usage read finds no credentials at once: a reading that says
// so stops the switch whatever email is named beside it, until a newer reading finds a login or
// the host names an email other than the one it named then.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPodClaudeSystemSignIn } from './rpc-pod-chat-usage-signin'
import {
  MINUTE,
  hostUsageSnapshot,
  usageHarness,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'
import { PodUsageWireSchema } from './rpc-pod-chat-usage-wire'

const NOW = Date.UTC(2026, 11, 13, 12, 30)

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

/** ChatGPT's second saved account, so its list stays with System default gone. */
const secondCodex = (value: HostUsageSnapshot) => {
  value.codex.accounts.push({
    ...value.codex.accounts[0],
    id: 'acct-codex-b',
    email: 'second@example.test'
  })
}

/** ChatGPT's System default signed in as `email`, or (null) signed out; in use or not. */
const codexSystem =
  (email: string | null, inUse = false) =>
  (value: HostUsageSnapshot) => {
    Object.assign(value.codex, {
      systemDefault:
        email === null
          ? { hasAuth: false, authKind: 'none' }
          : { hasAuth: true, authKind: 'oauth', email },
      activeAccountId: inUse ? null : 'acct-codex-a',
      activeAccountIdsByRuntime: { host: inUse ? null : 'acct-codex-a', wsl: {} }
    })
    Object.assign(value.rateLimits.codex, {
      usageMetadata: { readingAccount: host(inUse ? null : 'acct-codex-a') }
    })
  }

/** Claude on System default. */
const claudeOnSystem = (value: HostUsageSnapshot) => {
  Object.assign(value.claude, { activeAccountId: null })
  Object.assign(value.rateLimits.claude, { usageMetadata: { readingAccount: host(null) } })
}

/** Claude's System default read with no credentials found, cached while A is in use. */
const noCredentials = (value: HostUsageSnapshot) => {
  value.rateLimits.inactiveClaudeAccounts = [
    {
      accountId: 'claude-system-default',
      rateLimits: {
        ...value.rateLimits.claude,
        session: null,
        weekly: null,
        fableWeekly: null,
        status: 'unavailable',
        updatedAt: NOW - MINUTE,
        usageMetadata: { attemptedAccount: host(null), failureKind: 'missing-credentials' }
      },
      updatedAt: NOW,
      isFetching: false
    }
  ]
}

/** A provider's System default as the host says it: signed in at first, nobody or someone else
 *  there when read right before the switch, in use after it; and the host's answer to the switch. */
type Provider = {
  id: 'claude' | 'chatgpt'
  method: 'accounts.selectClaude' | 'accounts.selectCodex'
  signedIn: () => HostUsageSnapshot
  nobody: () => HostUsageSnapshot
  someoneElse: () => HostUsageSnapshot
  inUse: () => HostUsageSnapshot
  answer: () => unknown
  /** A saved account other than the one in use, and its id. */
  saved: { name: string; accountId: string }
}

const PROVIDERS: Record<string, Provider> = {
  ChatGPT: {
    id: 'chatgpt',
    method: 'accounts.selectCodex',
    signedIn: () => snapshot(secondCodex, codexSystem('cli@example.test')),
    nobody: () => snapshot(secondCodex, codexSystem(null)),
    someoneElse: () => snapshot(secondCodex, codexSystem('other@example.test')),
    inUse: () => snapshot(secondCodex, codexSystem('cli@example.test', true)),
    answer: () => snapshot(secondCodex, codexSystem('cli@example.test', true)).codex,
    saved: { name: 'second@example.test', accountId: 'acct-codex-b' }
  },
  Claude: {
    id: 'claude',
    method: 'accounts.selectClaude',
    signedIn: () => snapshot(),
    nobody: () => snapshot(noCredentials),
    someoneElse: () =>
      snapshot((value) => {
        Object.assign(value.claude, { systemDefaultOrganizationUuid: 'org-uuid-other-3c' })
      }),
    inUse: () => snapshot(claudeOnSystem),
    answer: () => snapshot(claudeOnSystem).claude,
    saved: { name: 'person@example.test', accountId: 'acct-claude-b' }
  }
}

type Harness = ReturnType<typeof usageHarness>

/** The sheet with the provider's System default signed in by the host's last word, and a switch
 *  to it pressed: the list read first is out. */
function pressed(provider: Provider) {
  const setup = usageHarness()
  setup.push({ type: 'ready', rosterRevision: 1, snapshot: provider.signedIn() })
  expect(setup.row(provider.id, SYSTEM)?.blocked).toBeNull()
  expect(setup.accounts(provider.id)?.held).toBe(false)
  const outcome = setup.switchTo(provider.id, SYSTEM)
  expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
  expect(setup.sentOf(provider.method)).toEqual([])
  expect(setup.last().switching).toMatchObject({ provider: provider.id })
  return { setup, outcome }
}

/** What happens to the list read right before the switch, and the reason the switch fails. */
const STOPS: Record<string, { act: (setup: Harness, provider: Provider) => void; reason: string }> =
  {
    'it finds nobody signed in there': {
      act: (setup, provider) => setup.answerReadFirst(provider.nobody()),
      reason: 'needs-sign-in'
    },
    'it finds someone else signed in there': {
      act: (setup, provider) => setup.answerReadFirst(provider.someoneElse()),
      reason: 'gone'
    },
    'it fails on the way': {
      act: (setup) => setup.pending.at(-1)?.fail(new Error('socket closed')),
      reason: 'offline'
    },
    'the host refuses it': {
      act: (setup) =>
        setup.pending.at(-1)?.refuse('internal_error', 'Codex usage endpoint returned 500'),
      reason: 'refused'
    },
    'its answer can’t be read': {
      act: (setup) => setup.answerReadFirst({ claude: 'not a roster' }),
      reason: 'unsupported'
    },
    'the connection changes before it answers': {
      act: (setup, provider) => {
        setup.link.generation += 1
        setup.answerReadFirst(provider.signedIn())
      },
      reason: 'gone'
    },
    'the stream opens again before it answers': {
      act: (setup, provider) => {
        const read = setup.pending.at(-1)
        setup.stop()
        setup.usage.subscribeUsage((state) => setup.states.push(state))
        read?.reply(provider.signedIn())
      },
      reason: 'gone'
    },
    'a frame PodChat couldn’t take arrives before it answers': {
      act: (setup, provider) => {
        const read = setup.pending.at(-1)
        const refused = provider.signedIn()
        refused.rateLimits.claude.session.usedPercent = 104
        setup.push({ type: 'snapshot', rosterRevision: 3, snapshot: refused })
        read?.reply(provider.signedIn())
      },
      reason: 'gone'
    }
  }

describe('a switch to System default, the list read right before it is sent', () => {
  for (const [name, provider] of Object.entries(PROVIDERS)) {
    it(`sends it once that list finds someone signed in there, and says it done, ${name}`, async () => {
      const { setup, outcome } = pressed(provider)
      setup.answerReadFirst(provider.signedIn())
      await settle()
      expect(setup.sentOf(provider.method)).toEqual([[provider.method, { accountId: null }]])
      setup.pending.at(-1)?.reply(provider.answer())
      await settle()
      expect(setup.sent().at(-1)).toEqual(['accounts.list', { refreshUsage: false }])
      setup.pending.at(-1)?.reply(provider.inUse())
      await expect(outcome).resolves.toEqual({ status: 'ok' })
      expect(setup.inUse(provider.id)).toBe(SYSTEM)
      expect(setup.sentOf('accounts.list')).toHaveLength(2)
    })

    for (const [stop, { act, reason }] of Object.entries(STOPS)) {
      it(`sends nothing where ${stop}, ${name}`, async () => {
        const { setup, outcome } = pressed(provider)
        act(setup, provider)
        await expect(outcome).resolves.toEqual({ status: 'failed', reason })
        expect(setup.sentOf(provider.method)).toEqual([])
        expect(setup.last().switching).toBeNull()
      })
    }

    it(`shows what that list found where it finds nobody signed in there, ${name}`, async () => {
      const { setup, outcome } = pressed(provider)
      setup.answerReadFirst(provider.nobody())
      await outcome
      expect(setup.accounts(provider.id)?.held).toBe(false)
      expect(setup.row(provider.id, SYSTEM)?.blocked ?? 'gone').not.toBeNull()
      await expect(setup.switchTo(provider.id, SYSTEM)).resolves.toMatchObject({
        status: 'failed'
      })
      expect(setup.sentOf('accounts.list')).toHaveLength(1)
      expect(setup.sentOf(provider.method)).toEqual([])
    })

    it(`sends a switch to a saved account at once, no list read first, ${name}`, async () => {
      const setup = usageHarness()
      setup.push({ type: 'ready', rosterRevision: 1, snapshot: provider.signedIn() })
      void setup.switchTo(provider.id, provider.saved.name)
      expect(setup.sent()).toEqual([[provider.method, { accountId: provider.saved.accountId }]])
    })
  }
})

const SECOND = 1000
const CLI = 'cli@example.test'
const OTHER = 'other@example.test'

/** Claude's System default as the host's roster names it: `email`, or (null) no email. */
const named = (email: string | null) => (value: HostUsageSnapshot) => {
  if (email !== null) {
    Object.assign(value.claude, { systemDefaultEmail: email })
  }
}

/** The two ways the host says it found no credentials at System default: `unavailable` where
 *  there is nothing to sign in with, `error` where a refresh token is left without its token. */
const NO_CREDENTIALS = ['unavailable', 'error'] as const
type NoCredentials = (typeof NO_CREDENTIALS)[number]

/** System default's reading the host cached while A is in use, read at `at`: numbers, or a
 *  failure of `kind` (no credentials found as `status` says, else `error`). */
const systemRead =
  (at: number, kind: string, status: NoCredentials = 'unavailable') =>
  (value: HostUsageSnapshot) => {
    const fine = kind === 'fine'
    value.rateLimits.inactiveClaudeAccounts = [
      {
        accountId: 'claude-system-default',
        rateLimits: {
          ...value.rateLimits.claude,
          ...(fine ? {} : { session: null, weekly: null, fableWeekly: null }),
          status: fine ? 'ok' : kind === 'missing-credentials' ? status : 'error',
          updatedAt: at,
          usageMetadata: fine
            ? { readingAccount: host(null) }
            : { attemptedAccount: host(null), failureKind: kind }
        },
        updatedAt: at,
        isFetching: false
      }
    ]
  }

/** No credentials found at the host a second after the first frame. */
const OUT_AT = NOW + SECOND

/** The sheet after `frames` (each pushed in turn, the first as `ready`), with A in use. */
function after(...frames: HostUsageSnapshot[]) {
  const setup = usageHarness()
  frames.forEach((frame, index) => {
    setup.push({
      type: index === 0 ? 'ready' : 'snapshot',
      rosterRevision: index + 1,
      snapshot: frame
    })
  })
  return setup
}

/** Presses System default, answers the list read first with `read`, and lets the switch end:
 *  the host's answer and the read back name System default in use as `email`. */
async function switchWithReadFirst(setup: Harness, read: HostUsageSnapshot, email: string) {
  const outcome = setup.switchTo('claude', SYSTEM)
  setup.answerReadFirst(read)
  await settle()
  if (setup.sentOf('accounts.selectClaude').length > 0) {
    setup.pending.at(-1)?.reply(snapshot(named(email), claudeOnSystem).claude)
    await settle()
    setup.pending.at(-1)?.reply(snapshot(named(email), claudeOnSystem))
  }
  return outcome
}

for (const status of NO_CREDENTIALS) {
  /** No credentials found at `at`, as `status` says. */
  const lapse = (at: number) => systemRead(at, 'missing-credentials', status)

  describe(`Claude’s System default, its email still named after its login is gone (${status})`, () => {
    it('sends nothing where the list read first finds no credentials beside that email (Astra R5f B1)', async () => {
      // A second after the first frame the host still names the email it read; six seconds after,
      // it names none. Either way the switch stops there.
      for (const email of [CLI, null]) {
        const setup = after(snapshot(named(CLI)))
        expect(setup.row('claude', SYSTEM)?.blocked).toBeNull()
        vi.setSystemTime(email === null ? NOW + 6 * SECOND : OUT_AT)
        const read = snapshot(named(email), lapse(OUT_AT))
        await expect(switchWithReadFirst(setup, read, CLI), String(email)).resolves.toEqual({
          status: 'failed',
          reason: 'needs-sign-in'
        })
        expect(setup.sentOf('accounts.selectClaude')).toEqual([])
        expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
        // The same reading beside the same email again changes nothing.
        setup.push({ type: 'snapshot', rosterRevision: 9, snapshot: read })
        expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
        await expect(setup.switchTo('claude', SYSTEM)).resolves.toMatchObject({ status: 'failed' })
        expect(setup.sentOf('accounts.list')).toHaveLength(1)
        expect(setup.sentOf('accounts.selectClaude')).toEqual([])
      }
    })

    it('stops a frame’s reading the same way, before anything is asked', async () => {
      const setup = after(snapshot(named(CLI)), snapshot(named(CLI), lapse(OUT_AT)))
      expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
      await expect(setup.switchTo('claude', SYSTEM)).resolves.toEqual({
        status: 'failed',
        reason: 'needs-sign-in'
      })
      expect(setup.sent()).toEqual([])
    })

    /** Each way someone signs in there again while the host still lists the old reading. */
    const SIGNED_IN_AGAIN: Record<
      string,
      { frames: HostUsageSnapshot[]; read: HostUsageSnapshot; email: string }
    > = {
      'an email named where none was': {
        frames: [snapshot(lapse(OUT_AT)), snapshot(named(CLI), lapse(OUT_AT))],
        read: snapshot(named(CLI), lapse(OUT_AT)),
        email: CLI
      },
      'the same email named again after none': {
        frames: [
          snapshot(named(CLI)),
          snapshot(named(CLI), lapse(OUT_AT)),
          snapshot(named(null), lapse(OUT_AT)),
          snapshot(named(CLI), lapse(OUT_AT))
        ],
        read: snapshot(named(CLI), lapse(OUT_AT)),
        email: CLI
      },
      'another email named': {
        frames: [
          snapshot(named(CLI)),
          snapshot(named(CLI), lapse(OUT_AT)),
          snapshot(named(OTHER), lapse(OUT_AT))
        ],
        read: snapshot(named(OTHER), lapse(OUT_AT)),
        email: OTHER
      },
      'a newer reading with numbers': {
        frames: [
          snapshot(named(CLI)),
          snapshot(named(CLI), lapse(OUT_AT)),
          snapshot(named(CLI), systemRead(OUT_AT + SECOND, 'fine'))
        ],
        read: snapshot(named(CLI), systemRead(OUT_AT + SECOND, 'fine')),
        email: CLI
      },
      'a newer reading with a lapsed token': {
        frames: [
          snapshot(named(CLI)),
          snapshot(named(CLI), lapse(OUT_AT)),
          snapshot(named(CLI), systemRead(OUT_AT + SECOND, 'stale-token'))
        ],
        read: snapshot(named(CLI), systemRead(OUT_AT + SECOND, 'stale-token')),
        email: CLI
      }
    }

    for (const [way, { frames, read, email }] of Object.entries(SIGNED_IN_AGAIN)) {
      it(`sends it once signed in there again, the old reading still listed: ${way}`, async () => {
        const setup = after(...frames.slice(0, -1))
        expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
        setup.push({ type: 'snapshot', rosterRevision: frames.length, snapshot: frames.at(-1) })
        expect(setup.row('claude', SYSTEM)?.blocked).toBeNull()
        expect(setup.row('claude', SYSTEM)?.reading.issue).not.toBe('sign-in')
        await expect(switchWithReadFirst(setup, read, email)).resolves.toEqual({ status: 'ok' })
        expect(setup.sentOf('accounts.selectClaude')).toEqual([
          ['accounts.selectClaude', { accountId: null }]
        ])
        expect(setup.inUse()).toBe(SYSTEM)
      })

      it(`stops again on a newer reading with no credentials found: ${way}`, async () => {
        // Whichever way the host says it found none this time.
        for (const again of NO_CREDENTIALS) {
          const setup = after(...frames)
          expect(setup.row('claude', SYSTEM)?.blocked).toBeNull()
          const newer = systemRead(OUT_AT + 2 * SECOND, 'missing-credentials', again)
          await expect(
            switchWithReadFirst(setup, snapshot(named(email), newer), email),
            again
          ).resolves.toEqual({ status: 'failed', reason: 'needs-sign-in' })
          expect(setup.sentOf('accounts.selectClaude')).toEqual([])
          expect(setup.row('claude', SYSTEM)?.blocked).toBe('needs-sign-in')
        }
      })
    }

    it('lets an answer’s own reading stop it where the rosters in force left that reading out', () => {
      const wire = (...bends: ((value: HostUsageSnapshot) => void)[]) =>
        PodUsageWireSchema.parse(snapshot(...bends))
      const signIn = createPodClaudeSystemSignIn()
      expect(signIn.observe(wire(named(CLI)), 1)).toBe(false)
      expect(signIn.allows(wire(named(CLI)), 1)).toBe(true)
      expect(signIn.allows(wire(named(CLI), lapse(OUT_AT)), 1)).toBe(false)
      // Asking changes nothing that was read.
      expect(signIn.allows(wire(named(CLI)), 1)).toBe(true)
      // A reading already counted, beside an email named since, no longer stops it.
      signIn.observe(wire(lapse(OUT_AT)), 1)
      signIn.observe(wire(named(CLI), lapse(OUT_AT)), 1)
      expect(signIn.allows(wire(named(CLI), lapse(OUT_AT)), 1)).toBe(true)
      // On another connection nothing read before counts.
      expect(signIn.allows(wire(named(CLI), lapse(OUT_AT)), 2)).toBe(false)
    })
  })
}

describe('Claude’s System default signed in there again, its reading needing a sign-in still', () => {
  it('stops it on a failure other than no credentials found that a sign-in fixes', async () => {
    for (const kind of ['keychain-unavailable', 'refreshable-credentials-without-token']) {
      const setup = after(
        snapshot(named(CLI)),
        snapshot(named(CLI), systemRead(OUT_AT, 'missing-credentials', 'error')),
        snapshot(named(OTHER), systemRead(OUT_AT + SECOND, kind))
      )
      expect(setup.row('claude', SYSTEM)?.blocked, kind).toBe('needs-sign-in')
      await expect(setup.switchTo('claude', SYSTEM), kind).resolves.toEqual({
        status: 'failed',
        reason: 'needs-sign-in'
      })
      expect(setup.sent(), kind).toEqual([])
    }
  })
})
