// @vitest-environment happy-dom
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import type * as Native from 'react-native'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodAlertTarget } from '../core/pod-notify-model'
import { PodChatApp } from './PodChatApp'

const activeListeners = new Set<(state: string) => void>()
const dimensions = vi.hoisted(() => ({ width: 760, height: 880, scale: 1, fontScale: 1 }))
vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof Native>('react-native-web')
  return {
    ...web,
    Keyboard: { ...web.Keyboard, metrics: () => undefined },
    useWindowDimensions: () => dimensions,
    AppState: {
      currentState: 'active',
      addEventListener(_event: string, listener: (state: string) => void) {
        activeListeners.add(listener)
        return { remove: () => activeListeners.delete(listener) }
      }
    }
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }))
vi.mock('./use-pod-safe-area', () => ({ usePodSafeArea: () => null }))
vi.mock('./PodStatusBar', () => ({ PodStatusBar: () => null }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
}))

it.each([390, 760])(
  'recovers after permission changes and suppresses only visible chats at width %i',
  async (width) => {
    dimensions.width = width
    const facade = createMockPodChat({ demoAlerts: true })
    const presenter = {
      checkPermission: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
      clearAll: vi.fn(async () => {}),
      requestPermission: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
      openSettings: vi.fn(async () => {}),
      show: vi.fn(async () => {}),
      dismiss: vi.fn(async () => {}),
      clearView: vi.fn(async () => {})
    }
    const app = (target?: PodAlertTarget) => (
      <PodChatApp
        facade={facade}
        presenter={presenter}
        initialView="chat"
        initialBotId="research"
        alertTarget={target}
        onPairPaste={() => {}}
        onPairScan={() => {}}
      />
    )
    let tree: ReactTestRenderer | undefined
    const button = (id: string) =>
      tree?.root.findAllByType(Pressable).find((node) => node.props.testID === id)
    const press = async (id: string) => {
      const node = button(id)
      if (!node) {
        throw new Error(`Missing ${id}`)
      }
      await act(async () => node.props.onPress({ nativeEvent: {} }))
    }
    try {
      await act(async () => {
        tree = create(app())
      })
      await press('pod-bot-pill')
      await press('pod-profile-host')
      expect(button('pod-notify-enabled')?.props.accessibilityState.checked).toBe(false)
      await press('pod-notify-enabled')
      expect(JSON.stringify(tree?.toJSON())).toContain('端末の通知設定を開く')
      await press('pod-notify-enabled')
      expect(button('pod-notify-awayOnly')?.props.accessibilityState.checked).toBe(true)
      await press('pod-notify-replies')
      expect(button('pod-notify-replies')?.props.accessibilityState.checked).toBe(false)
      await press('pod-notify-replies')
      await press('pod-sheet-host-close')
      presenter.checkPermission.mockResolvedValue(false)
      await press('pod-profile-host')
      expect(button('pod-notify-enabled')?.props.accessibilityState.checked).toBe(true)
      expect(JSON.stringify(tree?.toJSON())).toContain('端末の通知設定を開く')
      expect(JSON.stringify(tree?.toJSON())).not.toContain('もう一度オンに')
      presenter.checkPermission.mockResolvedValue(true)
      await act(async () => {
        for (const listener of activeListeners) {
          listener('active')
        }
      })
      expect(JSON.stringify(tree?.toJSON())).not.toContain('端末の通知設定を開く')
      expect(button('pod-notify-enabled')?.props.accessibilityState.checked).toBe(true)
      expect(presenter.requestPermission).toHaveBeenCalledTimes(2)
      await press('pod-sheet-host-close')
      await press('pod-profile-back')
      await act(async () =>
        facade.alerts?.demo?.('current', {
          hostId: 'mock',
          botId: 'research',
          chatId: 'research:home',
          itemsChatId: 'research:home'
        })
      )
      expect(presenter.show).not.toHaveBeenCalled()
      await act(async () => facade.alerts?.demo?.('reply', null))
      expect(presenter.show).toHaveBeenCalledTimes(1)
      await act(async () =>
        tree?.update(
          app({
            v: 1,
            kind: 'done',
            hostId: 'mock',
            botId: 'release',
            chatId: 'release:notes',
            itemUid: null
          })
        )
      )
      expect(button('pod-quick-release:notes')?.props.accessibilityState.selected).toBe(true)
      expect(presenter.clearView).toHaveBeenCalledWith({
        hostId: 'mock',
        botId: 'release',
        chatId: 'release:notes',
        itemsChatId: 'release:notes'
      })
    } finally {
      await act(async () => tree?.unmount())
    }
  }
)
