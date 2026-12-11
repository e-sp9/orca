import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodBotNotice, PodChatFacade } from '../core/pod-chat-facade'
import {
  POD_LIVE_FALLBACK_MS,
  usePodLiveRefresh,
  type PodLiveRefreshInput
} from './use-pod-live-refresh'

const app = vi.hoisted(() => ({
  state: 'active',
  listeners: new Set<(state: string) => void>()
}))
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return app.state
    },
    addEventListener: (_: string, listener: (state: string) => void) => {
      app.listeners.add(listener)
      return { remove: () => app.listeners.delete(listener) }
    }
  }
}))

let tree: ReactTestRenderer | undefined

function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  app.state = 'active'
})
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

/** A host whose notices the test sends. */
function noticeHost() {
  const listeners = new Set<(notice: PodBotNotice) => void>()
  const facade: PodChatFacade = {
    ...createMockPodChat(),
    source: 'rpc',
    subscribeBotChanges: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return {
    facade,
    listeners,
    send: (notice: PodBotNotice) => act(() => listeners.forEach((listener) => listener(notice)))
  }
}

function mount(input: Omit<PodLiveRefreshInput, 'readAll' | 'readBots' | 'readSelected'>) {
  const calls: string[] = []
  function Probe(props: typeof input) {
    usePodLiveRefresh({
      ...props,
      readAll: () => calls.push('all'),
      readBots: (ids) => calls.push(`bots:${[...ids].sort().join(',')}`),
      readSelected: () => calls.push('selected')
    })
    return null
  }
  act(() => {
    tree = create(<Probe {...input} />)
  })
  return calls
}

const bots = [
  { id: 'open', unsettledWorkerCount: 0 },
  { id: 'busy', unsettledWorkerCount: 2 },
  { id: 'quiet', unsettledWorkerCount: 0 }
]

it('reads just the bots a notice names, a burst once a second', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: 'open', bots })
  host.send({ kind: 'ready', replayed: false })
  host.send({ kind: 'changed', botIds: ['busy'] })
  host.send({ kind: 'changed', botIds: ['open', 'quiet'] })
  tick(0)
  expect(calls).toEqual(['selected', 'bots:busy,quiet'])
  host.send({ kind: 'changed', botIds: ['busy'] })
  tick(400)
  expect(calls).toHaveLength(2)
  tick(600)
  expect(calls).toEqual(['selected', 'bots:busy,quiet', 'bots:busy'])
})

it('reads everything for a notice naming no bot, a stream back after a gap, or the foreground', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: null, bots })
  host.send({ kind: 'changed', botIds: null })
  tick(1_000)
  host.send({ kind: 'ready', replayed: true })
  tick(1_000)
  app.state = 'background'
  host.send({ kind: 'changed', botIds: ['busy'] })
  act(() => {
    app.state = 'active'
    app.listeners.forEach((listener) => listener('active'))
  })
  tick(1_000)
  expect(calls).toEqual(['all', 'all', 'all'])
})

it('reads on its own while nothing is announced, and only the open bot and busy ones while it is', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: 'open', bots })
  tick(POD_LIVE_FALLBACK_MS)
  expect(calls).toEqual(['all'])
  host.send({ kind: 'ready', replayed: false })
  tick(POD_LIVE_FALLBACK_MS)
  expect(calls).toEqual(['all', 'selected', 'bots:busy'])
  host.send({ kind: 'lost' })
  tick(POD_LIVE_FALLBACK_MS)
  expect(calls).toEqual(['all', 'selected', 'bots:busy', 'all'])
})

it('stops reading while the link is down, and leaves the host when it unmounts', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: false, selectedBotId: 'open', bots })
  tick(POD_LIVE_FALLBACK_MS * 3)
  expect(calls).toEqual([])
  host.send({ kind: 'changed', botIds: ['busy'] })
  act(() => tree?.unmount())
  tree = undefined
  tick(POD_LIVE_FALLBACK_MS)
  expect(calls).toEqual([])
  expect(host.listeners.size).toBe(0)
  expect(app.listeners.size).toBe(0)
})

it('never polls the demo host', () => {
  const calls = mount({ facade: createMockPodChat(), connected: true, selectedBotId: 'open', bots })
  tick(POD_LIVE_FALLBACK_MS * 2)
  expect(calls).toEqual([])
})
