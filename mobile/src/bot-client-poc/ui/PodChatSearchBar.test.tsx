// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PodChatSearchBar } from './PodChatSearchBar'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

it('keeps the search field focused through Enter and returns focus on Escape', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'] })
  const trigger = document.createElement('button')
  const container = document.createElement('div')
  document.body.append(trigger, container)
  const root = createRoot(container)
  const paint = () => act(async () => vi.runAllTimers())

  try {
    await act(async () =>
      root.render(
        <PodChatSearchBar
          top={0}
          origin={trigger}
          covered={false}
          query="確認"
          count="2 / 2"
          canStep
          onQuery={() => {}}
          onStep={() => {}}
          onClose={() => root.render(null)}
          onFocusChange={() => {}}
        />
      )
    )
    await paint()
    const input = container.querySelector('input')
    if (!input) {
      throw new Error('Missing chat search input')
    }
    expect(document.activeElement).toBe(input)

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    await paint()
    expect.soft(document.activeElement).toBe(input)

    await act(async () => {
      input.focus()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await paint()
    expect(container.querySelector('input')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    trigger.remove()
    vi.useRealTimers()
  }
})
