import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodAlertPresenter, PodDiagnostics } from '../core/pod-notify-model'
import { usePodAlerts } from '../ui/use-pod-alerts'
import { usePodHostFacade } from './use-pod-host-facade'

vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) }
}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) =>
      key === 'podchat.notify.settings.v1' ? '{"enabled":true,"v":2}' : null,
    setItem: async () => {}
  }
}))

const host = { id: 'desk', name: 'Desktop', endpoint: 'ws://192.168.1.5:6768' }
const presenter: PodAlertPresenter = {
  checkPermission: async () => true,
  requestPermission: async () => true,
  openSettings: async () => {},
  clearAll: async () => {},
  clearView: async () => {},
  dismiss: async () => {},
  show: async () => {}
}

function pairedDesktop() {
  return fakeRpcClient({
    'bots.list': () => ({ bots: [], botsEnabled: true, hideBotCreatedWorkspaces: false }),
    'notifications.getMissedSince': () => ({ epoch: 'a', notifications: [] })
  })
}

it('reports the paired host subscription through the host facade and its replacement', async () => {
  const first = pairedDesktop()
  const second = pairedDesktop()
  let shown: PodDiagnostics | undefined
  function Screen({ facade }: { facade: PodChatFacade }) {
    shown = usePodAlerts({
      facade,
      bots: [],
      loaded: true,
      botId: null,
      chatId: null,
      itemsChatId: null,
      settingsOpen: true,
      open: () => {},
      showToast: () => {},
      presenter
    })?.diagnostics
    return null
  }
  function Host({ live }: { live: ReturnType<typeof createRpcPodChat> | null }) {
    const facade = usePodHostFacade(host.id, live, () => {})
    return facade ? <Screen facade={facade} /> : null
  }
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<Host live={createRpcPodChat({ client: first.client, host })} />)
  })
  await vi.waitFor(() => expect(first.streams.length).toBeGreaterThan(0))
  expect(shown?.state).toBe('connecting')
  await act(async () => first.streams[0]({ type: 'ready', epoch: 'a', subscriptionId: 'sub' }))
  expect(shown?.state).toBe('subscribed')
  await act(async () =>
    first.streams[0]({ type: 'error', error: { code: 'unauthorized', message: 'Pairing revoked' } })
  )
  expect(shown).toEqual({ state: 'error', error: 'Pairing revoked', running: false })

  await act(async () =>
    tree.update(<Host live={createRpcPodChat({ client: second.client, host })} />)
  )
  await vi.waitFor(() => expect(second.streams.length).toBeGreaterThan(0))
  await act(async () => second.streams[0]({ type: 'ready', epoch: 'a', subscriptionId: 'sub' }))
  expect(shown?.state).toBe('subscribed')
  await act(async () => tree.unmount())
})
