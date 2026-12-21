// @vitest-environment happy-dom

import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { usePodHostFacade } from '../entry/use-pod-host-facade'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { RpcClientConnectionState } from '../../transport/rpc/rpc-client-connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { PodChatApp } from './PodChatApp'
import { PodChatPane } from './PodChatPane'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { AccessibilityInfo, Pressable, ScrollView, Text, View } from 'react-native'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_DEMO_PINNED_IDS, podDemoGroups } from '../adapters/mock-pod-chat-demo-organize'
import { PodTimelineView } from './PodMessageViews'
import { PodMarkdown } from './PodMarkdown'
import { PodReplyReveal } from './PodReplyReveal'
import { usePodReplyMotion } from './PodWorking'
import { usePodTranscript } from './use-pod-chat-data'
import { podTimeline } from '../core/pod-timeline'
import type { PodMessage, PodTextMessage } from '../core/pod-chat-model'
import type { PodChatFacade, PodTranscriptListener } from '../core/pod-chat-facade'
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
const copy = vi.hoisted(() => vi.fn().mockResolvedValue(true))
vi.mock('expo-clipboard', () => ({ setStringAsync: copy }))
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

it('exposes the Needs you filter as pressed while Space narrows the talk list', async () => {
  dimensions.width = 390
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(
        <PodChatShell
          facade={createMockPodChat()}
          initialView="list"
          initialPinnedIds={POD_DEMO_PINNED_IDS}
          initialGroups={podDemoGroups([])}
          insets={{ top: 0, bottom: 0 }}
          mode="light"
          followingSystem
          onMode={ignore}
          onPairScan={ignore}
          onPairPaste={ignore}
        />
      )
    )
    const filter = container.querySelector<HTMLButtonElement>(
      'button[data-testid="pod-filter-needs-you"]'
    )
    if (!filter) {
      throw new Error('Missing the Needs you filter')
    }
    await act(async () => filter.focus())

    const snapshot = () => [
      filter.getAttribute('aria-pressed'),
      container.querySelectorAll('[data-testid^="pod-bot-row-"]').length
    ]
    const states = [snapshot()]
    for (let press = 0; press < 2; press++) {
      await act(async () => {
        const keyDown = filter.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
        )
        const keyUp = filter.dispatchEvent(
          new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true })
        )
        // Happy DOM does not synthesize the button's default click on Space.
        if (keyDown && keyUp) {
          filter.click()
        }
      })
      states.push(snapshot())
    }
    expect(states).toEqual([
      ['false', 8],
      ['true', 4],
      ['false', 8]
    ])
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('exposes the picked search filter chip as pressed', async () => {
  dimensions.width = 390
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(
        <PodChatShell
          facade={createMockPodChat()}
          initialView="list"
          initialPinnedIds={POD_DEMO_PINNED_IDS}
          initialGroups={podDemoGroups([])}
          insets={{ top: 0, bottom: 0 }}
          mode="light"
          followingSystem
          onMode={ignore}
          onPairScan={ignore}
          onPairPaste={ignore}
        />
      )
    )
    const button = (testID: string) => {
      const found = container.querySelector<HTMLButtonElement>(`button[data-testid="${testID}"]`)
      if (!found) {
        throw new Error(`Missing ${testID}`)
      }
      return found
    }
    await act(async () => button('pod-search-open').click())
    const chips = () =>
      Array.from(
        container.querySelectorAll('[data-testid="pod-search-filters"] button'),
        (chip) => `${chip.getAttribute('data-testid')}=${chip.getAttribute('aria-pressed')}`
      )
    const states = [chips()]
    for (const filter of ['pod-filter-needs-you', 'pod-filter-all']) {
      await act(async () => button(filter).click())
      states.push(chips())
    }
    expect(states).toEqual([
      ['pod-filter-all=true', 'pod-filter-needs-you=false', 'pod-filter-working=false'],
      ['pod-filter-all=false', 'pod-filter-needs-you=true', 'pod-filter-working=false'],
      ['pod-filter-all=true', 'pod-filter-needs-you=false', 'pod-filter-working=false']
    ])
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('exposes the active talk group as pressed on Web', async () => {
  dimensions.width = 390
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(
        <PodChatShell
          facade={createMockPodChat()}
          initialView="list"
          initialGroups={podDemoGroups()}
          insets={{ top: 0, bottom: 0 }}
          mode="light"
          followingSystem
          onMode={ignore}
          onPairScan={ignore}
          onPairPaste={ignore}
        />
      )
    )
    const all = container.querySelector('button[data-testid="pod-group-pill-all"]')
    const work = container.querySelector<HTMLButtonElement>(
      'button[data-testid="pod-group-pill-demo-work"]'
    )
    if (!all || !work) {
      throw new Error('Missing the All or Work group button')
    }
    const states = () =>
      [all, work].map((button) => [
        button.getAttribute('aria-pressed'),
        button.getAttribute('aria-selected')
      ])
    const initial = states()
    await act(async () => work.click())
    expect([initial, states()]).toEqual([
      [
        ['true', null],
        ['false', null]
      ],
      [
        ['false', null],
        ['true', null]
      ]
    ])
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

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

async function liveReplies(reduced = false, withPane = false) {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const preference = vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced)
  let tree!: ReactTestRenderer
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  let publish!: PodTranscriptListener
  const facade: PodChatFacade = {
    ...createMockPodChat(),
    openTranscript: (_, listener) => {
      publish = listener
      return ignore
    }
  }
  const handlers = {
    loadImage: async () => null,
    onOpenVisual: ignore,
    onOpenImage: ignore,
    onAnswer: ignore
  }
  function Chat() {
    const { transcript } = usePodTranscript(facade, 'notes', 'home')
    const motion = usePodReplyMotion(transcript?.arrival, false)
    return (
      <PodTimelineView
        handlers={handlers}
        entries={podTimeline(transcript?.messages ?? [], 0)}
        arrival={motion.arrival}
      />
    )
  }
  const old: PodTextMessage = {
    kind: 'text',
    role: 'assistant',
    id: 'old',
    at: null,
    streaming: false,
    get text() {
      return '履歴'
    }
  }
  const read = vi.spyOn(old, 'text', 'get')
  const send = (messages: PodMessage[], snapshot: boolean) =>
    act(() =>
      publish({ chatId: 'home', fence: 1, replying: false, ended: false, messages }, snapshot)
    )
  onTestFinished(() => {
    act(() => tree?.unmount())
    open.mockRestore()
    preference.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  await act(async () => {
    tree = create(withPane ? chatShell(facade, 'design') : <Chat />)
  })
  send([old], true)
  const reveals = () => tree.root.findAllByType(PodReplyReveal).filter((node) => node.props.arrival)
  const latest = () => tree.root.findAllByType(PodReplyReveal).at(-1)!
  const layout = (height: number) =>
    act(() =>
      latest()
        .findAllByType(View)[1]!
        .props.onLayout({ nativeEvent: { layout: { height } } })
    )
  const clip = () => latest().findAllByType(View)[0]!.props.style
  const next = {
    ...old,
    id: 'new',
    streaming: true,
    text: ['## 見出し', '', '```js', 'const n = 1\n'.repeat(30)].join('\n')
  }
  return {
    tree,
    old,
    next,
    send,
    read,
    open,
    latest,
    layout,
    clip,
    reveals
  }
}

it.each([false, true])(
  'reveals only live replies and cancels frames on reset (reduced=%s)',
  async (reduced) => {
    const { tree, old, next, send, read, layout, clip, reveals } = await liveReplies(reduced)
    expect(tree.root.findByType(PodMarkdown).props.text).toBe('履歴')
    expect(reveals()).toHaveLength(0)
    read.mockClear()
    send([old, next], false)
    expect(reveals()).toHaveLength(reduced ? 0 : 1)
    if (!reduced) {
      layout(700)
      act(() => {
        vi.advanceTimersByTime(400)
      })
      expect(clip().height).toBeGreaterThan(0)
      expect(clip().height).toBeLessThan(700)
      act(() => {
        vi.advanceTimersByTime(450)
      })
      expect(clip()).toBeUndefined()
      expect(vi.getTimerCount()).toBe(0)
      layout(800)
      expect(clip()).toBeUndefined()
    }
    expect(read).not.toHaveBeenCalled()
    expect(tree.root.findAllByType(PodMarkdown).at(-1)?.props.text).toBe(next.text)
    send([old, next], true)
    expect(reveals()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  }
)

it('starts an append at the measured snapshot height', async () => {
  const { old, next, send, layout, clip } = await liveReplies()
  send([old, next], true)
  layout(800)
  const appended = { ...next, text: `${next.text}more` }
  send([old, appended], false)
  expect(clip().height).toBe(800)
  layout(1000)
  expect(clip().height).toBe(800)
  act(() => {
    vi.advanceTimersByTime(32)
  })
  expect(clip().height).toBeGreaterThan(800)
})

it('keeps an unmeasured snapshot visible when its text is appended', async () => {
  const { old, next, send, clip } = await liveReplies()
  send([old, next], true)
  send([old, { ...next, text: `${next.text}more` }], false)
  expect(clip()).toBeUndefined()
})

it('finishes the first reply when a second one arrives', async () => {
  const { old, next, send, latest, reveals, layout } = await liveReplies()
  send([old, next], false)
  layout(700)
  const prior = latest()
  const second = { ...next, id: 'second' }
  send([old, next, second], false)
  expect(prior.findAllByType(View)[0]!.props.style).toBeUndefined()
  expect(reveals().map((node) => node.props.arrival.id)).toEqual(['second'])
})

it('releases the text clip before an image or a visual card', async () => {
  const { old, next, send, latest, reveals, layout } = await liveReplies()
  for (const tail of [
    { kind: 'image', role: 'assistant', id: 'photo', path: null, previewUri: null, at: null },
    { kind: 'visual', id: 'card', file: 'plot.html', title: null, at: null }
  ] as const) {
    send([old], true)
    send([old, next], false)
    layout(700)
    send([old, next, tail], false)
    expect(reveals()).toHaveLength(0)
    expect(latest().findAllByType(View)[0]!.props.style).toBeUndefined()
  }
})

it.each([
  ['onTouchStart', 200],
  ['onPointerDown', 200],
  ['onTouchStart', 2500]
] as const)('keeps the first Markdown press via %s after %i ms', async (event, delay) => {
  const { tree, old, next, send, latest, layout, clip, open } = await liveReplies(false, true)
  const messages = tree.root.findByType(PodChatPane).findAllByType(ScrollView)[0]!
  for (const role of ['button', 'link']) {
    const reply = {
      ...next,
      id: `${role}${delay}`,
      streaming: false,
      text: `[site](https://example.org/)\n\n\`\`\`js\nconst n = 1\n\`\`\`\n\n${'body '.repeat(60)}`
    }
    send([old, reply], false)
    layout(700)
    act(() => {
      vi.advanceTimersByTime(delay)
    })
    const markdown = latest().findByType(PodMarkdown)
    const target = markdown
      .findAllByType(Pressable)
      .find((node) => node.props.accessibilityRole === role)!
    expect(Boolean(clip())).toBe(delay === 200)
    act(() => messages.props[event]())
    expect(latest().findByType(PodMarkdown)).toBe(markdown)
    expect(clip()).toBeUndefined()
    copy.mockClear()
    open.mockClear()
    await act(async () => target.props.onPress())
    if (role === 'link') {
      expect(open).toHaveBeenCalledExactlyOnceWith('https://example.org/', '_blank', 'noopener')
    } else {
      expect(copy).toHaveBeenCalledExactlyOnceWith('const n = 1')
    }
  }
})

it.each([390, 760])(
  'answers a missing item from Home and refreshes both panes at %i',
  async (width) => {
    dimensions.width = width
    const mock = createMockPodChat({ needs: 'elsewhere', streamDelayMs: 0 })
    const facade: PodChatFacade = {
      ...mock,
      listNeedsYou: async (...args) =>
        (await mock.listNeedsYou(...args)).filter(
          (row) => row.itemNumber === 12 || row.itemNumber === 21
        ),
      listBots: async () =>
        (await mock.listBots()).map((b) =>
          b.id === 'release' ? { ...b, needsYou: b.needsYou - 3 } : b
        )
    }
    let tree!: ReactTestRenderer
    const button = (id: string) =>
      tree.root.findAllByType(Pressable).find((n) => n.props.testID === id)
    const press = async (id: string) =>
      act(async () => {
        button(id)!.props.onPress({ nativeEvent: {} })
      })
    const labels = () =>
      tree.root.findAllByType(Text).map((n) => [n.props.children].flat().join(''))
    try {
      await act(async () => {
        tree = create(chatShell(facade, 'release'))
      })
      if (width === 760) {
        expect(labels()).toContain('Needs you 2')
      }
      await press('pod-needs-elsewhere')
      await press('pod-choice-item:demo-item-21:e21-A')
      expect(button('pod-needs-elsewhere')).toBeUndefined()
      expect(button('pod-sheet-needs-elsewhere-close')).toBeUndefined()
      expect(labels()).toContain('タブにない Needs you はすべて回答しました')
      if (width === 390) {
        await press('pod-back')
      }
      expect(labels()).toContain('Needs you 1')
    } finally {
      await act(async () => tree.unmount())
    }
  }
)
