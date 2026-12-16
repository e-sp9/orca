// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podGlyphFor } from '../core/pod-shapes'
import { PodNewChatPickSheet } from './PodNewChatPickSheet'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('../../platform/keyboard/keyboard-occlusion', () =>
  vi.importActual('../../platform/keyboard/keyboard-occlusion.web')
)

it.each(['pod-new-pick-clear', 'pod-new-pick-empty-clear'])(
  'returns focus to the search field after pressing %s',
  async (clearId) => {
    const now = 0
    const bots = await createMockPodChat({ now: () => now }).listBots()
    const container = document.createElement('div')
    const root = createRoot(container)
    document.body.append(container)

    try {
      await act(async () =>
        root.render(
          <PodNewChatPickSheet
            topInset={0}
            bottomInset={0}
            origin={null}
            onClose={() => {}}
            onBack={() => {}}
            now={now}
            data={{
              bots,
              pinnedIds: [],
              pinsReady: true,
              glyphOf: podGlyphFor,
              loading: false,
              loaded: true,
              error: null,
              onRetry: () => {},
              connected: true,
              creatingBotId: null,
              onStart: () => {}
            }}
          />
        )
      )
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(
          container.querySelector('[data-testid="pod-sheet-new-pick-back"]')
        )
      )
      const input = container.querySelector('input')
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      if (!input || !setValue) {
        throw new Error('Missing bot search input')
      }
      const enterQuery = async (value: string) => {
        await act(async () => {
          setValue.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
      }

      await act(async () => input.focus())
      await enterQuery('zzz-no-such-bot')
      const clear = container.querySelector<HTMLElement>(`[data-testid="${clearId}"]`)
      if (!clear) {
        throw new Error(`Missing ${clearId}`)
      }
      await act(async () => clear.focus())
      expect(document.activeElement).toBe(clear)
      await act(async () => clear.click())

      expect(input.value).toBe('')
      expect(clear.isConnected).toBe(false)
      expect(document.activeElement).toBe(input)
      await enterQuery('Release')
      expect(container.querySelector('[data-testid="pod-new-pick-release"]')).not.toBeNull()
      expect(container.querySelector('[data-testid="pod-new-pick-design"]')).toBeNull()
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  }
)
