import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podBotWithThreads } from '../core/pod-bot-activity'
import { podListedBots } from '../core/pod-bot-list'
import type { PodThread } from '../core/pod-chat-model'
import type { PodBotNotice, PodChatFacade } from '../core/pod-chat-facade'
import {
  POD_LIVE_FALLBACK_MS,
  usePodLiveRefresh,
  type PodLiveRefreshInput
} from './use-pod-live-refresh'
import { usePodBots } from './use-pod-bots'
import { usePodThreads } from './use-pod-thread-list'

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

it('reads just the bots a notice names, a burst once a second', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: 'open' })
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
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: null })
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

it('finds a worker on an unselected Bot after ready when the host drops its notification', async () => {
  const host = noticeHost()
  let started = false
  const facade: PodChatFacade = {
    ...host.facade,
    async listBots(signal, options) {
      const listed = await host.facade.listBots(signal)
      return Promise.all(
        listed.map(async (bot) =>
          bot.id === options?.skipTreeBotId
            ? bot
            : podBotWithThreads(bot, await facade.listThreads(bot.id, signal), true)
        )
      )
    },
    async listThreads(botId, signal) {
      const threads = await host.facade.listThreads(botId, signal)
      if (botId !== 'research') {
        return threads
      }
      return threads.map((thread) =>
        started && thread.home
          ? {
              ...thread,
              running: [{ key: 'new-worker', title: 'new', state: 'running', startedAt: 1 }],
              runningTotal: 1
            }
          : { ...thread, running: [], runningTotal: 0 }
      )
    }
  }
  let visible: string[] = []
  let unsettled: number | undefined
  function Screen() {
    const list = usePodBots(facade)
    const selected = list.bots.find((bot) => bot.id === 'triage')?.id ?? null
    const threads = usePodThreads(facade, selected, undefined, list.readThreads)
    usePodLiveRefresh({
      facade,
      connected: true,
      selectedBotId: selected,
      readAll: (canRead) => {
        list.reloadLive(selected, canRead)
        threads.reloadLive(canRead)
      },
      readBots: list.refreshBots,
      readSelected: threads.reloadLive
    })
    unsettled = list.bots.find((bot) => bot.id === 'research')?.unsettledWorkerCount
    visible = podListedBots(list.bots, { filter: 'working', query: '', pinned: [] }).map(
      (bot) => bot.id
    )
    return null
  }
  await act(async () => {
    tree = create(<Screen />)
  })
  host.send({ kind: 'ready', replayed: false })
  expect(unsettled).toBe(0)
  expect(visible).not.toContain('research')
  started = true
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POD_LIVE_FALLBACK_MS)
  })
  expect(unsettled).toBe(1)
  expect(visible).toContain('research')
})

it('applies a slow selected tree and runs one trailing read for a burst of notices', async () => {
  const host = noticeHost()
  const requests: { answer: (threads: PodThread[]) => void; signal?: AbortSignal }[] = []
  const facade: PodChatFacade = {
    ...host.facade,
    listThreads: (_, signal) => new Promise((answer) => requests.push({ answer, signal }))
  }
  let current!: ReturnType<typeof usePodThreads>
  function Screen() {
    current = usePodThreads(facade, 'triage')
    usePodLiveRefresh({
      facade,
      connected: true,
      selectedBotId: 'triage',
      readAll: current.reloadLive,
      readBots: () => {},
      readSelected: current.reloadLive
    })
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  for (let index = 0; index < 3; index += 1) {
    host.send({ kind: 'changed', botIds: ['triage'] })
    tick(1_000)
  }
  expect(requests).toHaveLength(1)
  expect(requests[0]?.signal?.aborted).toBe(false)
  const initial = await host.facade.listThreads('triage')
  await act(async () => requests[0]?.answer(initial))
  expect(current.threads.map((thread) => thread.chatId)).toContain('triage:home')
  expect(requests).toHaveLength(2)
  await act(async () => requests[1]?.answer([]))
  expect(current.threads).toEqual([])
  expect(requests).toHaveLength(2)
})

it('drops queued refreshes that reach the throttle in the background, and drops replay there', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: true, selectedBotId: 'open' })
  host.send({ kind: 'changed', botIds: ['busy'] })
  tick(0)
  host.send({ kind: 'changed', botIds: ['quiet'] })
  app.state = 'background'
  tick(1_000)
  host.send({ kind: 'ready', replayed: true })
  tick(POD_LIVE_FALLBACK_MS)
  expect(calls).toEqual(['bots:busy'])
  act(() => {
    app.state = 'active'
    app.listeners.forEach((listener) => listener('active'))
  })
  tick(1_000)
  expect(calls).toEqual(['bots:busy', 'all'])
})

it('stops reading while the link is down, and leaves the host when it unmounts', () => {
  const host = noticeHost()
  const calls = mount({ facade: host.facade, connected: false, selectedBotId: 'open' })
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
  const calls = mount({ facade: createMockPodChat(), connected: true, selectedBotId: 'open' })
  tick(POD_LIVE_FALLBACK_MS * 2)
  expect(calls).toEqual([])
})
