import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import type { PodUsageProvider, PodUsageState } from '../core/pod-usage-model'
import {
  POD_USAGE_FALLBACK_GAP_MS,
  POD_USAGE_FALLBACK_LIMIT,
  POD_USAGE_REFRESH_COOLDOWN_MS,
  createRpcPodChatUsage,
  mergePodUsage
} from './rpc-pod-chat-usage'
import {
  MINUTE,
  POD_USAGE_SECRETS,
  deferredRpcClient,
  hostUsageSnapshot,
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

function snapshot(bend?: (snapshot: HostUsageSnapshot) => void): HostUsageSnapshot {
  const value = hostUsageSnapshot(NOW)
  bend?.(value)
  return value
}

/** The adapter over a client the test drives, and every state it delivered. */
function setUp() {
  const rpc = deferredRpcClient()
  const usage = createRpcPodChatUsage(rpc.client)
  const states: PodUsageState[] = []
  const stop = usage.subscribeUsage((state) => states.push(state))
  const last = () => states[states.length - 1]
  const provider = (id: PodUsageProvider['id']) =>
    last().usage?.providers.find((each) => each.id === id)
  const firstUse = (id: PodUsageProvider['id']) => provider(id)?.groups[0]?.windows[0]?.usedPercent
  const push = (payload: unknown) => rpc.streams[rpc.streams.length - 1].push(payload)
  return { ...rpc, usage, states, stop, last, provider, firstUse, push }
}

function expectNoSecrets(value: unknown) {
  const text = JSON.stringify(value)
  for (const secret of POD_USAGE_SECRETS) {
    expect(text).not.toContain(secret)
  }
  expect(text).not.toMatch(/orca|codex|antigravity/i)
}

describe('the stream', () => {
  it('is one per host, shared by every listener and closed with the last', () => {
    const rpc = deferredRpcClient()
    const usage = createRpcPodChatUsage(rpc.client)
    const first = usage.subscribeUsage(() => {})
    const second = usage.subscribeUsage(() => {})
    expect(rpc.streams.map((stream) => stream.method)).toEqual(['accounts.subscribe'])
    first()
    expect(rpc.streams[0].closed).toBe(false)
    second()
    expect(rpc.streams[0].closed).toBe(true)
    usage.subscribeUsage(() => {})
    expect(rpc.streams).toHaveLength(2)
  })

  it('delivers the state at once, then each snapshot, with nothing that names an account', () => {
    const setup = setUp()
    expect(setup.last()).toMatchObject({ status: 'loading', usage: null, live: false })
    setup.push({ type: 'ready', snapshot: snapshot() })
    expect(setup.last()).toMatchObject({ status: 'ready', live: true })
    expect(setup.last().usage?.providers.map((provider) => provider.state)).toEqual([
      'ready',
      'ready',
      'ready'
    ])
    expectNoSecrets(setup.states)
    // A later listener gets the last reading straight away.
    const late: PodUsageState[] = []
    setup.usage.subscribeUsage((state) => late.push(state))
    expect(late[0]).toBe(setup.last())
  })

  it('drops frames of a stream already closed', () => {
    const setup = setUp()
    const stale = setup.streams[0]
    setup.stop()
    setup.usage.subscribeUsage(() => {})
    stale.push({ type: 'ready', snapshot: snapshot() })
    expect(setup.last().usage).toBeNull()
  })
})

describe('a snapshot the official decoder refuses', () => {
  it('is read once more through accounts.list, which keeps the providers that are fine', async () => {
    const setup = setUp()
    const broken = snapshot((value) => {
      value.rateLimits.claude.session.usedPercent = 104
    })
    setup.push({ type: 'ready', snapshot: broken })
    expect(setup.pending.map(({ method, params }) => [method, params])).toEqual([
      ['accounts.list', { refreshUsage: false, refreshStaleUsage: true }]
    ])
    setup.pending[0].reply(broken)
    await settle()
    expect(setup.last().usage?.providers.map((provider) => provider.state)).toEqual([
      'failed',
      'ready',
      'ready'
    ])
    expect(setup.provider('claude')?.issue).toBe('unknown')
  })

  it('is read at most once a minute and a few times in a row, never by opening the stream again', async () => {
    const setup = setUp()
    const broken = snapshot((value) => {
      value.rateLimits.claude.session.usedPercent = 104
    })
    const refuse = async () => {
      setup.push({ type: 'snapshot', snapshot: broken })
      setup.push({ type: 'usageDelta', rosterRevision: 1, updates: [] })
      await settle()
    }
    await refuse()
    expect(setup.pending).toHaveLength(1)
    setup.pending[0].reply(broken)
    await refuse()
    expect(setup.pending).toHaveLength(1)
    for (let read = 2; read <= POD_USAGE_FALLBACK_LIMIT + 2; read += 1) {
      await vi.advanceTimersByTimeAsync(POD_USAGE_FALLBACK_GAP_MS)
      await refuse()
      setup.pending[setup.pending.length - 1].reply(broken)
      await settle()
    }
    expect(setup.pending).toHaveLength(POD_USAGE_FALLBACK_LIMIT)
    expect(setup.streams).toHaveLength(1)
    // A good snapshot starts the count again.
    setup.push({ type: 'ready', snapshot: snapshot() })
    await vi.advanceTimersByTimeAsync(POD_USAGE_FALLBACK_GAP_MS)
    await refuse()
    expect(setup.pending).toHaveLength(POD_USAGE_FALLBACK_LIMIT + 1)
  })

  it('after a stream error, shows the last values as not live and reads once instead', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    setup.push({ type: 'error', message: 'Orca accounts stream failed' })
    expect(setup.last()).toMatchObject({ status: 'ready', live: false })
    expect(setup.pending).toHaveLength(1)
    expect(setup.streams).toHaveLength(1)
    expectNoSecrets(setup.states)
  })
})

describe('今すぐ更新', () => {
  it('sends one forced read however often it is pressed, then pauses', async () => {
    const setup = setUp()
    const first = setup.usage.refreshUsage()
    const second = setup.usage.refreshUsage()
    expect(second).toBe(first)
    expect(setup.pending.map(({ method, params }) => [method, params])).toEqual([
      ['accounts.list', { refreshUsage: true, displayedAccounts: ['claude', 'codex'] }]
    ])
    expect(setup.last().refresh).toEqual({ running: true, availableAt: null })
    setup.pending[0].reply(snapshot())
    await expect(first).resolves.toEqual({ status: 'ok' })
    expect(setup.last()).toMatchObject({
      status: 'ready',
      refresh: { running: false, availableAt: NOW + POD_USAGE_REFRESH_COOLDOWN_MS }
    })
    await expect(setup.usage.refreshUsage()).resolves.toEqual({
      status: 'failed',
      reason: 'cooldown'
    })
    expect(setup.pending).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(POD_USAGE_REFRESH_COOLDOWN_MS)
    expect(setup.last().refresh).toEqual({ running: false, availableAt: null })
    void setup.usage.refreshUsage()
    expect(setup.pending).toHaveLength(2)
  })

  it('fails in PodChat’s own words, never the host’s', async () => {
    const setup = setUp()
    const refused = setup.usage.refreshUsage()
    setup.pending[0].refuse('forbidden', 'Orca accounts are disabled for paired phones')
    const outcome = await refused
    expect(outcome).toEqual({ status: 'failed', reason: 'refused' })
    expect(setup.last().status).toBe('unavailable')
    expectNoSecrets([outcome, setup.states])
  })

  it('tells an older host without the method, a timeout and a lost link apart', async () => {
    const setup = setUp()
    const missing = setup.usage.refreshUsage()
    setup.pending[0].refuse('method_not_found', 'accounts.list')
    await expect(missing).resolves.toEqual({ status: 'failed', reason: 'unsupported' })
    await vi.advanceTimersByTimeAsync(POD_USAGE_REFRESH_COOLDOWN_MS)
    const slow = setup.usage.refreshUsage()
    setup.pending[1].fail(markRpcDeliveryUnknown(new Error('Request timed out: accounts.list')))
    await expect(slow).resolves.toEqual({ status: 'failed', reason: 'timeout' })
    await vi.advanceTimersByTimeAsync(POD_USAGE_REFRESH_COOLDOWN_MS)
    setup.link.state = 'disconnected'
    await expect(setup.usage.refreshUsage()).resolves.toEqual({
      status: 'failed',
      reason: 'offline'
    })
    expect(setup.pending).toHaveLength(2)
  })

  it('keeps waiting after a timeout with nothing read, and says so for an answer it cannot read', async () => {
    const setup = setUp()
    const slow = setup.usage.refreshUsage()
    setup.pending[0].fail(markRpcDeliveryUnknown(new Error('Request timed out: accounts.list')))
    await slow
    expect(setup.last().status).toBe('loading')
    await vi.advanceTimersByTimeAsync(POD_USAGE_REFRESH_COOLDOWN_MS)
    const odd = setup.usage.refreshUsage()
    setup.pending[1].reply({ rateLimits: 'not an object' })
    await expect(odd).resolves.toEqual({ status: 'failed', reason: 'unreadable' })
    expect(setup.last().status).toBe('unreadable')
  })

  it('drops an answer from a connection that was replaced meanwhile', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const refreshed = setup.usage.refreshUsage()
    setup.link.generation += 1
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.claude.session.usedPercent = 90
        value.rateLimits.claude.updatedAt = NOW + MINUTE
      })
    )
    await expect(refreshed).resolves.toEqual({ status: 'ok' })
    expect(setup.firstUse('claude')).toBe(3)
  })

  it('never rolls back what the stream delivered while the answer was on its way', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const refreshed = setup.usage.refreshUsage()
    // Antigravity's own lane finishes first and arrives on the stream.
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        value.rateLimits.antigravity.buckets[2].usedPercent = 9
        value.rateLimits.antigravity.updatedAt = NOW + MINUTE
      })
    })
    expect(setup.firstUse('gemini')).toBe(9)
    // The list answers late: an older Antigravity reading, and a newer Claude one.
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.claude.session.usedPercent = 12
        value.rateLimits.claude.updatedAt = NOW + 2 * MINUTE
      })
    )
    await refreshed
    expect(setup.firstUse('gemini')).toBe(9)
    expect(setup.firstUse('claude')).toBe(12)
  })
})

describe('a login switch the stream reported', () => {
  it('is not undone by a list answer from before it', async () => {
    const setup = setUp()
    setup.push({ type: 'ready', snapshot: snapshot() })
    const refreshed = setup.usage.refreshUsage()
    setup.push({
      type: 'snapshot',
      snapshot: snapshot((value) => {
        value.claude.activeAccountId = 'acct-claude-b'
      })
    })
    expect(setup.provider('claude')?.state).toBe('loading')
    setup.pending[0].reply(
      snapshot((value) => {
        value.rateLimits.claude.updatedAt = NOW + 2 * MINUTE
      })
    )
    await refreshed
    expect(setup.provider('claude')).toMatchObject({ state: 'loading', groups: [] })
  })
})

describe('merging two answers', () => {
  const claude = (usedPercent: number, updatedAt: number): PodUsageProvider => ({
    id: 'claude',
    state: 'ready',
    groups: [
      {
        id: 'main',
        windows: [
          { id: 'main:weekly', kind: 'weekly', usedPercent, resetsAt: null, windowMinutes: 10_080 }
        ]
      }
    ],
    issue: null,
    updatedAt,
    resetCredits: null
  })
  const blank = (id: PodUsageProvider['id']): PodUsageProvider => ({
    id,
    state: 'not-set-up',
    groups: [],
    issue: null,
    updatedAt: null,
    resetCredits: null
  })
  const projection = (provider: PodUsageProvider, slot: string) => ({
    providers: [provider, blank('chatgpt'), blank('gemini')],
    slots: { claude: slot, chatgpt: null, gemini: null }
  })

  it('keeps a newer reading of the same login over an older one', () => {
    const kept = mergePodUsage(null, projection(claude(40, 10), 'a'), false)
    expect(mergePodUsage(kept, projection(claude(20, 5), 'a'), false).providers[0]).toBe(
      kept.providers[0]
    )
  })

  it('takes another login’s reading whatever its age', () => {
    const kept = mergePodUsage(null, projection(claude(40, 10), 'a'), false)
    expect(
      mergePodUsage(kept, projection(claude(20, 5), 'b'), false).providers[0].groups[0].windows[0]
        .usedPercent
    ).toBe(20)
  })

  it('lets a list answer the stream overtook replace only an older reading of the same login', () => {
    const kept = mergePodUsage(null, projection(claude(40, 10), 'a'), false)
    expect(mergePodUsage(kept, projection(claude(20, 5), 'b'), true).providers[0]).toBe(
      kept.providers[0]
    )
    expect(mergePodUsage(kept, projection(claude(60, 11), 'a'), true).providers[0].updatedAt).toBe(
      11
    )
  })
})
