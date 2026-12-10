// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text } from 'react-native'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { PodChatShell } from './PodChatShell'

vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof import('react-native')>('react-native-web')
  return {
    ...web,
    Keyboard: { ...web.Keyboard, metrics: () => undefined },
    useWindowDimensions: () => ({ width: 840, height: 880, scale: 1, fontScale: 1 })
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null }
}))

it('retains a chat picked from another bot while its list is unavailable and creates on that bot', async () => {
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
  const ignore = () => {}
  let tree: ReactTestRenderer | undefined
  const press = async (testID: string, long = false) => {
    const button = tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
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
      tree = create(
        <PodChatShell
          facade={facade}
          initialBotId="design"
          initialView="chat"
          insets={{ top: 0, bottom: 0 }}
          mode="light"
          followingSystem
          onMode={ignore}
          onPairScan={ignore}
          onPairPaste={ignore}
        />
      )
    })
    await press('pod-bot-row-release', true)
    await press('pod-bot-actions-threads')
    failReleaseRead = true
    await press('pod-thread-release:notes')
    const header = tree?.root
      .findAllByType(Pressable)
      .find((node) => node.props.testID === 'pod-bot-pill')
    expect(header?.findAllByType(Text).map((text) => text.props.children)).toContain('公開ノート')
    await press('pod-quick-all')
    expect(
      tree?.root
        .findAllByType(Pressable)
        .find((node) => node.props.testID === 'pod-thread-release:notes')?.props.accessibilityState
        .checked
    ).toBe(true)
    await press('pod-sheet-threads-close')

    failReleaseRead = false
    await press('pod-bot-row-design')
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
