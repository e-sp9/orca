// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodSpeechSession, PodSpeechState } from '../speech/pod-speech-session'
import { PodChatShell } from './PodChatShell'
import { PodSpeechProvider } from './pod-speech-context'

const dimensions = vi.hoisted(() => ({ width: 390, height: 844, scale: 1, fontScale: 1 }))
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
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null }
}))

const ignore = () => {}

/** A session that is always reading something, and records what the chat screen asks of it. */
function recordingSession() {
  const calls: string[] = []
  const state: PodSpeechState = {
    handsfree: false,
    model: 'ready',
    progress: null,
    current: { key: 'm1', source: 'manual', playing: true },
    failure: null
  }
  const session: PodSpeechSession = {
    getState: () => state,
    subscribe: () => () => {},
    setHandsfree: ignore,
    setChat: (chatId) => calls.push(`chat:${chatId}`),
    speak: ignore,
    stop: () => calls.push('stop'),
    retry: ignore,
    dismissFailure: ignore,
    dispose: ignore
  }
  return { session, calls }
}

async function mount(facade: ReturnType<typeof createMockPodChat>) {
  const recorded = recordingSession()
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(
      <PodSpeechProvider value={{ session: recorded.session }}>
        <PodChatShell
          facade={facade}
          initialBotId="release"
          initialView="chat"
          insets={{ top: 0, bottom: 0 }}
          mode="light"
          followingSystem
          onMode={ignore}
          onPairScan={ignore}
          onPairPaste={ignore}
        />
      </PodSpeechProvider>
    )
  })
  const press = async (testID: string) => {
    const found = tree.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
    if (!found) {
      throw new Error(`Missing ${testID}`)
    }
    await act(async () => found.props.onPress({ nativeEvent: {} }))
  }
  const type = async (text: string) => {
    const input = tree.root.findAllByProps({ testID: 'pod-composer-input' })[0]
    await act(async () => input?.props.onChangeText(text))
  }
  return { tree, calls: recorded.calls, press, type }
}

it('stops what is read when the profile covers the chat, and reads in it again once it closes', async () => {
  const screen = await mount(createMockPodChat())
  const opened = screen.calls.findLast((call) => call.startsWith('chat:'))
  expect(opened).toMatch(/^chat:release/)
  await screen.press('pod-bot-pill')
  expect(screen.tree.root.findAllByProps({ testID: 'pod-profile' }).length).toBeGreaterThan(0)
  expect(screen.calls.at(-1)).toBe('chat:null')
  await act(async () => screen.tree.unmount())
})

it('stops what is read when a failed message is sent again from its bar', async () => {
  const facade = createMockPodChat()
  const send = facade.send
  const refused = Promise.withResolvers<{ status: 'rejected'; message: string }>()
  let first = true
  facade.send = (...args) => {
    if (first) {
      first = false
      return refused.promise
    }
    return send(...args)
  }
  const screen = await mount(facade)
  const stops = () => screen.calls.filter((call) => call === 'stop').length
  await screen.type('返事をください')
  await screen.press('pod-send')
  const sent = stops()
  // A newer draft is typed while the first send is out; the refusal then waits in its bar.
  await screen.type('次の質問')
  await act(async () => refused.resolve({ status: 'rejected', message: '送れませんでした' }))
  const before = stops()
  expect(before).toBeGreaterThan(sent)
  await screen.press('pod-send-failed-retry')
  expect(stops()).toBe(before + 1)
  await act(async () => screen.tree.unmount())
})
