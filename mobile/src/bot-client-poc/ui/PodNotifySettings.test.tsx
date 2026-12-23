// @vitest-environment happy-dom
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { act as actDom } from 'react'
import { createRoot } from 'react-dom/client'
import { Pressable } from 'react-native'
import type * as Native from 'react-native'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodAlertPresenter, PodAlertTarget } from '../core/pod-notify-model'
import { previewHealth } from '../web-preview/preview-health'
import { PodChatApp } from './PodChatApp'
import { PodHealthProvider } from './pod-health-context'

const activeListeners = new Set<(state: string) => void>()
const dimensions = vi.hoisted(() => ({ width: 760, height: 880, scale: 1, fontScale: 1 }))
const platform = vi.hoisted(() => ({ OS: 'web' }))
vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof Native>('react-native-web')
  return {
    ...web,
    Platform: {
      ...web.Platform,
      get OS() {
        return platform.OS
      }
    },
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
vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))
vi.mock('./use-pod-safe-area', () => ({ usePodSafeArea: () => null }))
vi.mock('./PodStatusBar', () => ({ PodStatusBar: () => null }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
}))

function renderPhone(
  facade: ReturnType<typeof createMockPodChat>,
  presenter: PodAlertPresenter,
  bridge = previewHealth(null)
) {
  let tree: ReactTestRenderer | undefined
  const app = (target?: PodAlertTarget) => (
    <PodHealthProvider value={bridge ? { bridge } : undefined}>
      <PodChatApp
        facade={facade}
        presenter={presenter}
        initialView="chat"
        initialBotId="research"
        alertTarget={target}
        onPairPaste={() => {}}
        onPairScan={() => {}}
      />
    </PodHealthProvider>
  )
  const button = (id: string) =>
    tree?.root.findAllByType(Pressable).find((node) => node.props.testID === id)
  return {
    button,
    mount: () =>
      act(async () => {
        tree = create(app())
      }),
    unmount: () => act(async () => tree?.unmount()),
    tapAlert: (target: PodAlertTarget) => act(async () => tree?.update(app(target))),
    press: async (id: string, long = false) => {
      const node = button(id)
      if (!node) {
        throw new Error(`Missing ${id}`)
      }
      await act(async () =>
        node.props[long ? 'onLongPress' : 'onPress']({
          nativeEvent: { pageX: 20, pageY: 40 }
        })
      )
    },
    text: () => JSON.stringify(tree?.toJSON())
  }
}

function alertPresenter() {
  return {
    checkPermission: vi.fn(async () => true),
    clearAll: vi.fn(async () => {}),
    requestPermission: vi.fn(async () => true),
    openSettings: vi.fn(async () => {}),
    show: vi.fn(async () => {}),
    dismiss: vi.fn(async () => {}),
    clearView: vi.fn<PodAlertPresenter['clearView']>(async () => {})
  }
}

async function mountWebSettings(health: 'off' | 'unavailable' = 'off') {
  const bridge = previewHealth(health)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await actDom(async () => root.unmount())
    container.remove()
  })
  await actDom(async () =>
    root.render(
      <PodHealthProvider value={bridge ? { bridge } : undefined}>
        <PodChatApp
          facade={createMockPodChat({ demoAlerts: true })}
          presenter={alertPresenter()}
          initialView="chat"
          initialBotId="research"
          onPairPaste={() => {}}
          onPairScan={() => {}}
        />
      </PodHealthProvider>
    )
  )
  return (id: string) => {
    const element = container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (!element) {
      throw new Error(`Missing ${id}`)
    }
    return element
  }
}

async function pressSwitchKey(toggle: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  await actDom(async () => {
    toggle.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
    toggle.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
  })
}

it.each(['pod-profile-pin', 'pod-notify-enabled', 'pod-health-enabled'])(
  '%s publishes its Web state and responds once to Space, Enter and click',
  async (id) => {
    const find = await mountWebSettings()
    await actDom(async () => find('pod-bot-pill').click())
    if (id !== 'pod-profile-pin') {
      await actDom(async () => find('pod-profile-host').click())
    }
    const toggle = find(id)
    await actDom(async () => toggle.focus())
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await pressSwitchKey(toggle, ' ')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    for (const init of [
      { repeat: true },
      { isComposing: true },
      { keyCode: 229 },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true }
    ]) {
      for (const key of [' ', 'Enter']) {
        await pressSwitchKey(toggle, key, init)
        expect(toggle.getAttribute('aria-checked')).toBe('true')
      }
    }
    await pressSwitchKey(toggle, 'Enter')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await actDom(async () => toggle.click())
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  }
)

it('reports disabled Web switches and ignores Space, Enter and click', async () => {
  const find = await mountWebSettings('unavailable')
  await actDom(async () => find('pod-bot-pill').click())
  await actDom(async () => find('pod-profile-host').click())
  await actDom(async () => find('pod-notify-enabled').click())
  for (const id of ['pod-health-enabled', 'pod-notify-keepAlive']) {
    const toggle = find(id)
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    await pressSwitchKey(toggle, ' ')
    await pressSwitchKey(toggle, 'Enter')
    await actDom(async () => toggle.click())
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  }
})

it('keeps checked and disabled in native accessibilityState', async () => {
  platform.OS = 'android'
  const phone = renderPhone(
    createMockPodChat({ demoAlerts: true }),
    alertPresenter(),
    previewHealth('off')
  )
  onTestFinished(async () => {
    await phone.unmount()
    platform.OS = 'web'
  })
  await phone.mount()
  await phone.press('pod-bot-pill')
  const expectNativeSwitch = (id: string, checked: boolean, disabled?: boolean) => {
    const props = phone.button(id)?.props
    expect(props?.accessibilityRole).toBe('switch')
    expect(props?.accessibilityState).toEqual({ checked, disabled })
    expect(props?.['aria-checked']).toBeUndefined()
    expect(props?.onKeyDownCapture).toBeUndefined()
  }
  expectNativeSwitch('pod-profile-pin', false)
  await phone.press('pod-profile-pin')
  expectNativeSwitch('pod-profile-pin', true)
  await phone.press('pod-profile-host')
  for (const id of ['pod-notify-enabled', 'pod-health-enabled']) {
    expectNativeSwitch(id, false, false)
    await phone.press(id)
    expectNativeSwitch(id, true, false)
  }
  expectNativeSwitch('pod-notify-keepAlive', false, true)
})

it.each([390, 760])(
  'recovers after permission changes and presents replies in the open chat at width %i',
  async (width) => {
    dimensions.width = width
    const facade = createMockPodChat({ demoAlerts: true })
    const presenter = alertPresenter()
    presenter.checkPermission.mockResolvedValueOnce(false)
    presenter.requestPermission.mockResolvedValueOnce(false)
    const phone = renderPhone(facade, presenter)
    const { button, press } = phone
    try {
      await phone.mount()
      await press('pod-bot-pill')
      await press('pod-profile-host')
      expect(button('pod-notify-enabled')?.props['aria-checked']).toBe(false)
      await press('pod-notify-enabled')
      expect(phone.text()).toContain('端末の通知設定を開く')
      await press('pod-notify-enabled')
      expect(button('pod-notify-awayOnly')?.props['aria-checked']).toBe(false)
      await press('pod-notify-awayOnly')
      expect(button('pod-notify-awayOnly')?.props['aria-checked']).toBe(true)
      await press('pod-notify-replies')
      expect(button('pod-notify-replies')?.props['aria-checked']).toBe(false)
      await press('pod-notify-replies')
      await press('pod-sheet-host-close')
      presenter.checkPermission.mockResolvedValue(false)
      await press('pod-profile-host')
      expect(button('pod-notify-enabled')?.props['aria-checked']).toBe(true)
      expect(phone.text()).toContain('端末の通知設定を開く')
      expect(phone.text()).not.toContain('もう一度オンに')
      presenter.checkPermission.mockResolvedValue(true)
      await act(async () => {
        for (const listener of activeListeners) {
          listener('active')
        }
      })
      expect(phone.text()).not.toContain('端末の通知設定を開く')
      expect(button('pod-notify-enabled')?.props['aria-checked']).toBe(true)
      expect(presenter.requestPermission).toHaveBeenCalledTimes(2)
      expect(phone.text()).toContain('Direct  ·  購読中')
      expect(phone.text()).not.toContain('常駐停止')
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
      expect(presenter.show).toHaveBeenCalledOnce()
      await act(async () => facade.alerts?.demo?.('reply', null))
      expect(presenter.show).toHaveBeenCalledTimes(2)
    } finally {
      await phone.unmount()
    }
  }
)

it('clears the target when opening a bot chat, switching threads or tapping a notification', async () => {
  dimensions.width = 760
  const presenter = alertPresenter()
  const phone = renderPhone(createMockPodChat({ demoAlerts: true }), presenter)
  try {
    await phone.mount()
    await phone.press('pod-bot-row-release', true)
    await phone.press('pod-bot-actions-profile')
    expect(phone.button('pod-profile-back')).toBeDefined()
    expect(presenter.clearView).not.toHaveBeenCalled()
    await phone.press('pod-profile-back')

    await phone.press('pod-bot-row-release')
    await phone.press('pod-quick-release:notes')
    await phone.tapAlert({
      v: 1,
      kind: 'done',
      hostId: 'mock',
      botId: 'release',
      chatId: 'release:handoff',
      itemUid: null
    })
    expect(phone.button('pod-quick-release:handoff')?.props.accessibilityState.selected).toBe(true)
    expect(presenter.clearView.mock.calls).toEqual([
      [{ hostId: 'mock', botId: 'release', chatId: 'release:home', itemsChatId: null }],
      [{ hostId: 'mock', botId: 'release', chatId: 'release:notes', itemsChatId: 'release:notes' }],
      [
        {
          hostId: 'mock',
          botId: 'release',
          chatId: 'release:handoff',
          itemsChatId: 'release:handoff'
        }
      ]
    ])
  } finally {
    await phone.unmount()
  }
})

it('reports success, permission denial and a disabled channel for the test notification', async () => {
  dimensions.width = 390
  const presenter = {
    ...alertPresenter(),
    showTest: vi
      .fn<NonNullable<PodAlertPresenter['showTest']>>()
      .mockResolvedValueOnce('sent')
      .mockResolvedValueOnce('channel-disabled')
  }
  presenter.requestPermission.mockResolvedValueOnce(false)
  const phone = renderPhone(createMockPodChat({ demoAlerts: true }), presenter)
  try {
    await phone.mount()
    await phone.press('pod-bot-pill')
    await phone.press('pod-profile-host')
    await phone.press('pod-notify-test')
    expect(phone.text()).toContain('通知権限がオフです')
    expect(presenter.showTest).not.toHaveBeenCalled()
    await phone.press('pod-notify-test')
    expect(phone.text()).toContain('テスト通知を送信しました')
    await phone.press('pod-notify-test')
    expect(phone.text()).toContain('通知チャンネルがオフになっています')
    expect(phone.text()).not.toContain('テスト通知を送信しました')
  } finally {
    await phone.unmount()
  }
})

it('shows subscription and keep-alive diagnostics and uses the known Relay route while offline', async () => {
  dimensions.width = 390
  const facade = createMockPodChat({ demoAlerts: true })
  let connected = true
  const getHost = facade.getHost
  facade.getHost = () => ({ ...getHost(), state: connected ? 'connected' : 'connecting' })
  let started: (() => void) | undefined
  const presenter: PodAlertPresenter = {
    ...alertPresenter(),
    startKeepAlive(_ended, onStarted) {
      started = onStarted
      return { stop() {}, setStatus() {} }
    }
  }
  const phone = renderPhone(facade, presenter)
  try {
    await phone.mount()
    await phone.press('pod-bot-pill')
    await phone.press('pod-profile-host')
    expect(phone.text()).toContain('Direct  ·  購読停止  ·  常駐停止')
    await phone.press('pod-notify-enabled')
    await phone.press('pod-notify-keepAlive')
    await act(async () => started?.())
    expect(phone.text()).toContain('Direct  ·  購読中  ·  常駐中')

    connected = false
    await act(async () => facade.alerts?.demo?.('relay', null))
    expect(phone.text()).toContain('未接続  ·  再接続中  ·  常駐停止')
    expect(phone.text()).toContain('Relay では接続を保てません')
    expect(phone.text()).not.toContain('電池の消費が増えます')
    connected = true
    await act(async () => facade.alerts?.demo?.('relay', null))
    expect(phone.text()).toContain('Relay  ·  購読中  ·  常駐停止')
  } finally {
    await phone.unmount()
  }
})
