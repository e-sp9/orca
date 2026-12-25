// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import { PodThemeSegments } from './PodSettingsGroup'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))

it('selects a theme once with Space and keeps Enter and click available', async () => {
  const onChoice = vi.fn()
  const parentKeyDown = vi.fn()
  function ThemePicker() {
    const [choice, setChoice] = useState<PodThemeChoice>('light')
    return (
      <div onKeyDown={parentKeyDown}>
        <PodThemeSegments
          choice={choice}
          onChoice={(next) => {
            onChoice(next)
            setChoice(next)
          }}
          testID="themes"
        />
      </div>
    )
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await act(async () => root.render(<ThemePicker />))
  const dark = container.querySelector<HTMLElement>('[data-testid="themes-dark"]')
  const light = container.querySelector<HTMLElement>('[data-testid="themes-light"]')
  if (!dark || !light) {
    throw new Error('Missing the appearance choices')
  }

  async function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}) {
    const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    await act(async () => {
      target.dispatchEvent(down)
      target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
    })
    return down
  }

  await act(async () => dark.focus())
  expect(dark.getAttribute('aria-checked')).toBe('false')
  const down = await press(dark, ' ')
  expect(dark.getAttribute('aria-checked')).toBe('true')
  expect(light.getAttribute('aria-checked')).toBe('false')
  expect(onChoice).toHaveBeenCalledExactlyOnceWith('dark')
  expect(down.defaultPrevented).toBe(true)
  expect(parentKeyDown).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(dark)

  expect((await press(dark, ' ')).defaultPrevented).toBe(true)
  expect(dark.getAttribute('aria-checked')).toBe('true')
  expect(parentKeyDown).not.toHaveBeenCalled()

  await act(async () => light.focus())
  for (const init of [
    { repeat: true },
    { isComposing: true },
    { keyCode: 229 },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true }
  ]) {
    await press(light, ' ', init)
  }
  expect(onChoice.mock.calls).toEqual([['dark'], ['dark']])
  expect(light.getAttribute('aria-checked')).toBe('false')

  await press(light, 'Enter')
  expect(light.getAttribute('aria-checked')).toBe('true')
  await act(async () => dark.click())
  expect(dark.getAttribute('aria-checked')).toBe('true')
  expect(onChoice.mock.calls).toEqual([['dark'], ['dark'], ['light'], ['dark']])
})
