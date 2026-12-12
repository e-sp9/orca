// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { demoPodUsage } from '../adapters/mock-pod-chat-demo-usage'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodHostLink } from '../core/pod-chat-model'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageSnapshot,
  type PodUsageState
} from '../core/pod-usage-model'
import { usePodUsage, type PodUsageHandle } from './use-pod-usage'

const app = vi.hoisted(() => ({
  state: 'active',
  listeners: new Set<(state: string) => void>()
}))
vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof import('react-native')>('react-native-web')
  return {
    ...web,
    AppState: {
      get currentState() {
        return app.state
      },
      addEventListener: (_: string, listener: (state: string) => void) => {
        app.listeners.add(listener)
        return { remove: () => app.listeners.delete(listener) }
      }
    }
  }
})

const NOW = new Date(2026, 11, 12, 12, 40).getTime()
let tree: ReactTestRenderer | undefined
let handle: PodUsageHandle | undefined

beforeEach(() => {
  app.state = 'active'
})
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  handle = undefined
})

/** A host whose usage the test sends, counting who listens. */
function usageHost() {
  const listeners = new Set<(state: PodUsageState) => void>()
  let opened = 0
  const facade: PodChatFacade = {
    ...createMockPodChat({ usage: 'none' }),
    source: 'rpc',
    subscribeUsage: (listener) => {
      opened += 1
      listeners.add(listener)
      listener(POD_USAGE_EMPTY_STATE)
      return () => listeners.delete(listener)
    },
    refreshUsage: async () => ({ status: 'ok' })
  }
  const send = (usage: PodUsageSnapshot | null) =>
    act(() =>
      listeners.forEach((listener) =>
        listener({ ...POD_USAGE_EMPTY_STATE, status: 'ready', usage, live: true })
      )
    )
  return { facade, send, listening: () => listeners.size, opened: () => opened }
}

function Probe(props: { facade: PodChatFacade; host: PodHostLink }) {
  handle = usePodUsage(props.facade, props.host, NOW)
  return null
}

function host(state: PodHostLink['state']): PodHostLink {
  return { hostId: 'h', name: 'desk', path: 'direct', state }
}

function render(facade: PodChatFacade, state: PodHostLink['state'] = 'connected') {
  act(() => {
    tree = create(<Probe facade={facade} host={host(state)} />)
  })
}

function rerender(facade: PodChatFacade, state: PodHostLink['state']) {
  act(() => tree?.update(<Probe facade={facade} host={host(state)} />))
}

function moveApp(state: string) {
  act(() => {
    app.state = state
    app.listeners.forEach((listener) => listener(state))
  })
}

/** The calm demo reading with one window's share changed. */
function usageWith(changes: Record<string, number>): PodUsageSnapshot {
  const usage = demoPodUsage('normal', NOW)
  if (!usage) {
    throw new Error('no demo usage')
  }
  return {
    providers: usage.providers.map((provider) => ({
      ...provider,
      groups: provider.groups.map((group) => ({
        ...group,
        windows: group.windows.map((window) => {
          const key = `${provider.id}:${window.id}`
          return key in changes ? { ...window, usedPercent: changes[key] } : window
        })
      }))
    }))
  }
}

it('listens only while connected and in front, keeping the last reading across a gap', () => {
  const usage = usageHost()
  render(usage.facade, 'disconnected')
  expect(usage.opened()).toBe(0)
  rerender(usage.facade, 'connected')
  expect(usage.listening()).toBe(1)
  usage.send(usageWith({}))
  moveApp('background')
  expect(usage.listening()).toBe(0)
  expect(handle?.state.status).toBe('ready')
  moveApp('active')
  expect(usage.listening()).toBe(1)
  expect(usage.opened()).toBe(2)
  rerender(usage.facade, 'connecting')
  expect(usage.listening()).toBe(0)
})

it('drops the orange dot once seen and brings it back for another window running low', () => {
  const usage = usageHost()
  render(usage.facade)
  usage.send(usageWith({ 'claude:main:weekly': 86 }))
  expect(handle?.dot).toBe('warning')
  act(() => handle?.markSeen())
  expect(handle?.dot).toBe('none')
  expect(handle?.label).toBe('使用量とリミット。残りわずかな枠が 1 件あります')
  usage.send(usageWith({ 'claude:main:weekly': 87, 'gemini:third-party:weekly': 81 }))
  expect(handle?.dot).toBe('warning')
  act(() => handle?.markSeen())
  // A window that recovered is forgotten, so running low again marks it anew.
  usage.send(usageWith({ 'claude:main:weekly': 87 }))
  usage.send(usageWith({ 'claude:main:weekly': 87, 'gemini:third-party:weekly': 81 }))
  expect(handle?.dot).toBe('warning')
})

it('marks the same window again once a switch puts another login in use', () => {
  const usage = usageHost()
  render(usage.facade)
  const inUse = (mark: string): PodUsageSnapshot => {
    const low = usageWith({ 'claude:main:weekly': 86 })
    return {
      providers: low.providers.map((provider) =>
        provider.id === 'claude' ? { ...provider, activeMark: mark } : provider
      )
    }
  }
  usage.send(inUse('work'))
  act(() => handle?.markSeen())
  expect(handle?.dot).toBe('none')
  usage.send(inUse('personal'))
  expect(handle?.dot).toBe('warning')
})

it('keeps the red dot after the sheet was seen', () => {
  const usage = usageHost()
  render(usage.facade)
  usage.send(usageWith({ 'chatgpt:main:weekly': 100 }))
  act(() => handle?.markSeen())
  expect(handle?.dot).toBe('limit')
  expect(handle?.label).toBe('使用量とリミット。ChatGPT の 週次枠が上限に達しています')
})

it('marks nothing while the host is away', () => {
  const usage = usageHost()
  render(usage.facade)
  usage.send(usageWith({ 'claude:main:five-hour': 100 }))
  rerender(usage.facade, 'disconnected')
  expect(handle?.dot).toBe('none')
  expect(handle?.connected).toBe(false)
})

it('tells a host without usage apart', async () => {
  render(createMockPodChat({ usage: 'none' }))
  expect(handle?.supported).toBe(false)
  await expect(handle?.refresh()).resolves.toEqual({ status: 'failed', reason: 'unsupported' })
})
