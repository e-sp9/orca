// @vitest-environment happy-dom

import { useMemo, useState } from 'react'
import { usePodHostFacade } from '../entry/use-pod-host-facade'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { RpcClientConnectionState } from '../../transport/rpc/rpc-client-connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { PodChatApp } from './PodChatApp'
import { PodChatPane } from './PodChatPane'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodThread } from '../core/pod-chat-model'
import { PodChatShell } from './PodChatShell'

const dimensions = vi.hoisted(() => ({ width: 840, height: 880, scale: 1, fontScale: 1 }))
vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof import('react-native')>('react-native-web')
  return {
    ...web,
    Keyboard: { ...web.Keyboard, metrics: () => undefined },
    useWindowDimensions: () => dimensions
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }))
vi.mock('./use-pod-safe-area', () => ({ usePodSafeArea: () => null }))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null }
}))

const ignore = () => {}

function chatShell(facade: PodChatFacade, initialBotId: string) {
  return (
    <PodChatShell
      facade={facade}
      initialBotId={initialBotId}
      initialView="chat"
      insets={{ top: 0, bottom: 0 }}
      mode="light"
      followingSystem
      onMode={ignore}
      onPairScan={ignore}
      onPairPaste={ignore}
    />
  )
}

it.each([840, 320])('switches bots and creates a chat at width %i', async (width) => {
  dimensions.width = width
  const mock = createMockPodChat()
  let failReleaseRead = false
  const facade = {
    ...mock,
    listThreads: async (botId: string, signal?: AbortSignal) => {
      if (botId === 'release' && failReleaseRead) {
        throw new Error('Unavailable')
      }
      return mock.listThreads(botId, signal)
    }
  }
  let tree: ReactTestRenderer | undefined
  const findButton = (testID: string) =>
    tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
  const press = async (testID: string, long = false) => {
    const button = findButton(testID)
    if (!button) {
      throw new Error(`Missing ${testID}`)
    }
    await act(async () => {
      const handler = long ? button.props.onLongPress : button.props.onPress
      handler({ nativeEvent: {} })
    })
  }
  try {
    await act(async () => {
      tree = create(chatShell(facade, 'design'))
    })
    if (width === 320) {
      await press('pod-back')
      expect(tree?.root.findAllByProps({ testID: 'pod-chat-pane' })).toEqual([])
    }
    await press('pod-bot-row-release', true)
    await press('pod-bot-actions-threads')
    failReleaseRead = true
    await press('pod-thread-release:notes')
    const selected = findButton('pod-quick-release:notes')
    expect(selected?.props.accessibilityLabel).toContain('公開ノート')
    expect(selected?.props.accessibilityState.selected).toBe(true)
    await press('pod-quick-all')
    expect(findButton('pod-thread-release:notes')?.props.accessibilityState.checked).toBe(true)
    await press('pod-sheet-threads-close')

    failReleaseRead = false
    if (width === 320) {
      await press('pod-back')
    }
    await press('pod-bot-row-design')
    if (width === 320) {
      await press('pod-back')
    }
    await press('pod-bot-row-release', true)
    await press('pod-bot-actions-threads')
    failReleaseRead = true
    await press('pod-thread-new')
    expect((await mock.listThreads('release')).map((thread) => thread.title)).toContain(
      '新しいチャット'
    )
    expect((await mock.listThreads('design')).map((thread) => thread.title)).toEqual(['Home'])
  } finally {
    await act(async () => tree?.unmount())
  }
})

it('shows the quick bar using the bot count until the host lists only Home', async () => {
  dimensions.width = 320
  const mock = createMockPodChat()
  const home = (await mock.listThreads('release')).filter((thread) => thread.home)
  const pending = Promise.withResolvers<PodThread[]>()
  const facade = { ...mock, listThreads: () => pending.promise }
  let tree: ReactTestRenderer | undefined
  try {
    await act(async () => {
      tree = create(chatShell(facade, 'release'))
    })
    expect(tree?.root.findAllByProps({ testID: 'pod-quick-threads' }).length).toBeGreaterThan(0)
    expect(tree?.root.findAllByProps({ testID: 'pod-quick-release:notes' })).toEqual([])
    await act(async () => pending.resolve(home))
    expect(tree?.root.findAllByProps({ testID: 'pod-quick-threads' })).toEqual([])
  } finally {
    await act(async () => tree?.unmount())
  }
})

it('keeps the open chat and draft through a Direct client replacement', async () => {
  dimensions.width = 840
  const host = { id: 'h', name: 'desk' }
  const link = new RpcClientConnectionState({
    endpoint: 'ws://localhost',
    getReconnectAttempt: () => 0,
    isClosed: () => false
  })
  link.publish('connected')
  const replies = (name: string) => ({
    'bots.list': () => ({
      bots: [
        {
          id: 'b1',
          name,
          folder: 'notes',
          folderWorkspaceId: 'notes',
          agent: 'claude',
          paused: false,
          avatar: null,
          notifications: { needsPermission: false, taskComplete: false, couldNotFinish: false },
          members: [],
          slack: null,
          linear: null,
          github: null,
          google: false,
          chatSessionId: 'home'
        }
      ],
      botsEnabled: true,
      hideBotCreatedWorkspaces: false,
      needsYou: {}
    }),
    'bots.chatTree': () => ({
      chats: [
        {
          chatId: 'home',
          title: 'Home',
          origin: 'home',
          live: 'idle',
          lastActiveAt: 100,
          unread: false,
          closed: false,
          running: [],
          runningTotal: 0,
          finished: [],
          finishedTotal: 0,
          failedTotal: 0
        }
      ],
      workspaceChats: {}
    })
  })
  const clientA = fakeRpcClient(replies('Before'), undefined, link)
  const clientB = fakeRpcClient(replies('After'))
  clientA.client.getActivePath = clientB.client.getActivePath = () => 'tailscale'
  const replacement = Promise.withResolvers<RpcClient>()
  function Route() {
    const [client, setClient] = useState<RpcClient | null>(clientA.client)
    const live = useMemo(() => client && createRpcPodChat({ client, host }), [client])
    const forceReconnect = () => {
      setClient(null)
      void replacement.promise.then(setClient)
    }
    const facade = usePodHostFacade(host.id, live, forceReconnect)
    return facade ? (
      <PodChatApp
        facade={facade}
        initialBotId="b1"
        initialView="chat"
        onPairScan={ignore}
        onPairPaste={ignore}
      />
    ) : null
  }
  let tree!: ReactTestRenderer
  const input = () => tree.root.findAllByProps({ testID: 'pod-composer-input' })[0]!
  try {
    await act(async () => {
      tree = create(<Route />)
    })
    const app = tree.root.findByType(PodChatApp)
    await act(async () => {
      input().props.onChangeText('draft')
      link.publish('reconnecting')
    })
    await act(async () => {
      tree.root
        .findAllByType(Pressable)
        .find((node) => node.props.testID === 'pod-bots-retry')!
        .props.onPress()
    })
    const check = (name: string) => {
      expect(tree.root.findByType(PodChatApp)).toBe(app)
      expect(tree.root.findAllByProps({ testID: 'pod-bot-row-b1' }).length).toBeGreaterThan(0)
      expect(tree.root.findByType(PodChatPane).props.bot.name).toBe(name)
      expect(tree.root.findByType(PodChatPane).props.thread.chatId).toBe('home')
      expect(input().props.value).toBe('draft')
    }
    check('Before')
    await act(async () => {
      replacement.resolve(clientB.client)
    })
    check('After')
    expect(clientB.calls).toContainEqual(expect.objectContaining({ method: 'agentSession.hold' }))
  } finally {
    await act(async () => tree?.unmount())
  }
})
