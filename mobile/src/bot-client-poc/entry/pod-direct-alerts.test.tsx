import { useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { HostProfile } from '../../host-catalog/host-profile'
import { peekHosts } from '../../host-catalog/host-store'
import { connect } from '../../transport/rpc/direct-rpc-connect'
import { createStableLogicalRpcClient } from '../../transport/connection/stable-logical-rpc-client'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodAlertPresenter } from '../core/pod-notify-model'
import { usePodAlerts } from '../ui/use-pod-alerts'
import { openPodDirectAlerts } from './pod-direct-alerts'
import { usePodHostFacade } from './use-pod-host-facade'

const listeners = new Set<(state: string) => void>()
vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener(_event: string, listener: (state: string) => void) {
      listeners.add(listener)
      return { remove: () => listeners.delete(listener) }
    }
  }
}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) =>
      key === 'podchat.notify.settings.v1' ? '{"enabled":true,"keepAlive":true}' : null,
    setItem: async () => {}
  }
}))
vi.mock('../../host-catalog/host-store', () => ({ peekHosts: vi.fn() }))
vi.mock('../../transport/rpc/direct-rpc-connect', () => ({ connect: vi.fn() }))
vi.mock('../../transport/encryption/mobile-device-key-auth-session', () => ({
  prepareMobileDeviceKeyAuthSession: vi.fn()
}))

const host: HostProfile = {
  id: 'desk',
  name: 'Desktop',
  endpoint: 'ws://192.168.1.5:6768',
  lastConnected: 1,
  publicKeyB64: 'key',
  deviceToken: 'token',
  relay: {
    v: 1,
    directorUrl: 'https://relay.onorca.dev',
    cellUrl: 'https://cell.relay.onorca.dev',
    assignmentEpoch: 1,
    relayHostId: '0123456789abcdef',
    e2eeFraming: 2
  }
}

function desktop() {
  const socket = fakeRpcClient({
    'bots.list': () => ({ bots: [], botsEnabled: true, hideBotCreatedWorkspaces: false }),
    'notifications.getMissedSince': () => ({ epoch: 'a', notifications: [] })
  })
  socket.client.close = () => {}
  return socket
}

it('hands off before parent passive cleanup and delivers each live question once over direct only', () =>
  checkHandoff(false))

it('keeps the host facade live through child alert cleanup on unmount', () => checkHandoff(true))

async function checkHandoff(withSession: boolean) {
  vi.mocked(peekHosts).mockReturnValue([{ ...host }])
  const screen = desktop()
  const background = desktop()
  const client = createStableLogicalRpcClient(screen.client, 'lan')
  const order: string[] = []
  vi.mocked(connect).mockImplementationOnce((endpoint) => {
    order.push(endpoint)
    return background.client
  })
  const live = {
    ...createRpcPodChat({ client, host }),
    openDirectAlerts: () => openPodDirectAlerts(host, client)
  }
  const shown: string[] = []
  let end = () => {}
  const presenter: PodAlertPresenter = {
    startKeepAlive(ended) {
      end = () => ended('stopped')
      return { stop: () => {}, setReconnecting: () => {} }
    },
    checkPermission: async () => true,
    requestPermission: async () => true,
    openSettings: async () => {},
    clearAll: async () => {},
    clearView: async () => {},
    dismiss: async () => {},
    show: async (alert) => {
      shown.push(alert.title)
    }
  }
  function Screen({ facade }: { facade: PodChatFacade }) {
    usePodAlerts({
      facade,
      bots: [],
      loaded: true,
      botId: null,
      chatId: null,
      itemsChatId: null,
      settingsOpen: false,
      open: () => {},
      showToast: () => {},
      presenter
    })
    return null
  }
  function Host() {
    const facade = usePodHostFacade(host.id, live, () => {})
    return facade ? <Screen facade={facade} /> : null
  }
  function Provider() {
    useEffect(
      () => () => {
        order.push('close')
        client.close()
      },
      []
    )
    return withSession ? <Host /> : <Screen facade={live} />
  }
  const ready = { type: 'ready', epoch: 'a', subscriptionId: 'sub' }
  const question = (seq: number) => ({
    type: 'notification',
    source: 'agent-task-complete',
    agentState: 'blocked',
    title: String(seq),
    body: '?',
    notificationEpoch: 'a',
    notificationSeq: seq
  })
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<Provider />)
  })
  const lists = () => screen.calls.filter((call) => call.method === 'bots.list').length
  screen.streams[1]({ type: 'botsChanged', kinds: ['chats', 'workers', 'status'] })
  await Promise.resolve()
  expect(lists()).toBe(1)
  screen.streams[1]({ type: 'botsChanged', kinds: ['bot'] })
  await vi.waitFor(() => expect(lists()).toBe(2))
  screen.streams[0](ready)
  screen.streams[0](question(1))
  await vi.waitFor(() => expect(shown).toEqual(['1']))
  listeners.forEach((change) => change('background'))
  await act(async () => tree?.unmount())
  expect(order).toEqual(['ws://192.168.1.5:6768', 'close'])
  screen.streams[0](question(2))
  background.streams[0](ready)
  background.streams[0](question(2))
  await vi.waitFor(() => expect(shown).toEqual(['1', '2']))
  end()
}

it('never dials for an active or pending relay, a relay address or a replaced key', () => {
  const previous = desktop().client
  vi.mocked(connect).mockClear()
  vi.mocked(peekHosts).mockReturnValue([host])
  expect(openPodDirectAlerts(host, previous)).toBeNull()
  previous.getActivePath = () => 'tailscale'
  previous.getPendingPath = () => 'relay'
  expect(openPodDirectAlerts(host, previous)).toBeNull()
  previous.getPendingPath = () => null
  for (const endpoint of [
    'wss://relay.onorca.dev',
    'wss://cell.relay.onorca.dev',
    'ws://169.254.1.1'
  ]) {
    vi.mocked(peekHosts).mockReturnValue([{ ...host, endpoint }])
    expect(openPodDirectAlerts(host, previous)).toBeNull()
  }
  vi.mocked(peekHosts).mockReturnValue([{ ...host, publicKeyB64: 'replacement' }])
  expect(openPodDirectAlerts(host, previous)).toBeNull()
  expect(connect).not.toHaveBeenCalled()
})

it('resumes reads on the replacement host client and cancels pending reads on teardown', async () => {
  const first = createRpcPodChat({ client: desktop().client, host })
  const next = desktop()
  const second = createRpcPodChat({ client: next.client, host })
  const ready = Promise.withResolvers<PodChatFacade>()
  function Provider({ live }: { live: typeof first | null }) {
    const facade = usePodHostFacade(host.id, live, () => {})
    useEffect(() => {
      if (facade) {
        ready.resolve(facade)
      }
    }, [facade])
    return null
  }
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<Provider live={first} />)
  })
  const facade = await ready.promise
  await act(async () => tree.update(<Provider live={null} />))
  const resumed = expect(facade.listBots()).resolves.toEqual([])
  await act(async () => tree.update(<Provider live={second} />))
  await resumed
  expect(next.calls.some((call) => call.method === 'bots.list')).toBe(true)

  await act(async () => tree.update(<Provider live={null} />))
  vi.useFakeTimers()
  try {
    const timedOut = expect(facade.listBots()).rejects.toThrow('Timed out while connecting')
    await vi.advanceTimersByTimeAsync(15_000)
    await timedOut
  } finally {
    vi.useRealTimers()
  }
  const controller = new AbortController()
  const aborted = expect(facade.listBots(controller.signal)).rejects.toThrow('Read cancelled')
  controller.abort()
  await aborted
  const disposed = expect(facade.listBots()).rejects.toThrow('Read cancelled')
  await act(async () => tree.unmount())
  await disposed
})

it('resumes image reads on the replacement client and returns null after disposal', async () => {
  function imageHost(content: string) {
    const { client } = fakeRpcClient({
      'files.readChatImage': () => ({ isImage: true, mimeType: 'image/png', content })
    })
    return createRpcPodChat({ client, host })
  }
  const first = imageHost('YWJj')
  const second = imageHost('ZGVm')
  const ready = Promise.withResolvers<PodChatFacade>()
  function Provider({ live }: { live: typeof first | null }) {
    const facade = usePodHostFacade(host.id, live, () => {})
    useEffect(() => {
      if (facade) {
        ready.resolve(facade)
      }
    }, [facade])
    return null
  }
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<Provider live={first} />)
  })
  const facade = await ready.promise
  const read = () => facade.readImage('/host/photo.png', 'workspace')
  expect(await read()).toBe('data:image/png;base64,YWJj')

  await act(async () => tree.update(<Provider live={null} />))
  const resumed = read()
  await act(async () => tree.update(<Provider live={second} />))
  expect(await resumed).toBe('data:image/png;base64,ZGVm')

  await act(async () => tree.update(<Provider live={null} />))
  const disposed = read()
  await act(async () => tree.unmount())
  expect(await disposed).toBeNull()
  expect(await read()).toBeNull()
})
