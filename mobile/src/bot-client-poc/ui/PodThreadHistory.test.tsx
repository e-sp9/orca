// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_NO_THREAD_MARKS } from '../core/pod-thread-shelves'
import { PodThreadHistory } from './PodThreadHistory'
import { POD_NO_THREAD_CHANGES } from './use-pod-thread-list'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('../../platform/keyboard/keyboard-occlusion', () =>
  vi.importActual('../../platform/keyboard/keyboard-occlusion.web')
)

it('returns focus to the history search field when its clear button is pressed', async () => {
  const now = 0
  const facade = createMockPodChat({ now: () => now })
  const bot = (await facade.listBots()).find(({ id }) => id === 'release')
  if (!bot) {
    throw new Error('Missing Release Manager')
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.append(container)

  try {
    await act(async () =>
      root.render(
        <PodThreadHistory
          facade={facade}
          bot={bot}
          chatId={bot.homeChatId}
          now={now}
          origin={null}
          topInset={0}
          bottomInset={0}
          creatingThread={false}
          marks={POD_NO_THREAD_MARKS}
          changes={POD_NO_THREAD_CHANGES}
          onClose={() => {}}
          onElsewhere={() => {}}
          onPickThread={() => {}}
          onNewThread={() => {}}
          onThreadActions={() => {}}
          onHideMany={() => {}}
        />
      )
    )
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        container.querySelector('[data-testid="pod-sheet-threads-close"]')
      )
    )
    const input = container.querySelector<HTMLInputElement>('[data-testid="pod-thread-search"]')
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    if (!input || !setValue) {
      throw new Error('Missing history search input')
    }
    await act(async () => {
      input.focus()
      setValue.call(input, '依存')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const clear = container.querySelector<HTMLElement>('[data-testid="pod-thread-clear"]')
    if (!clear) {
      throw new Error('Missing history search clear button')
    }
    await act(async () => clear.focus())
    expect(document.activeElement).toBe(clear)
    await act(async () => clear.click())

    expect(input.value).toBe('')
    expect(clear.isConnected).toBe(false)
    expect(document.activeElement).toBe(input)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
