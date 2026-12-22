// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Pressable } from 'react-native'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createPodSpeechSession } from '../speech/pod-speech-session'
import { PodSpeechProvider } from './pod-speech-context'
import { PodSpeechToggle } from './PodSpeechControls'

const platform = vi.hoisted(() => ({ OS: 'web' }))
vi.mock('react-native', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('react-native-web')),
  Platform: platform
}))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))

function speechToggle() {
  const session = createPodSpeechSession({
    engine: {
      prepare: async () => ({ cached: true, bytes: 0 }),
      synthesize: async () => null,
      cancel: () => {}
    },
    player: { play: async () => 'ended', stop: () => {} }
  })
  const unlock = vi.fn()
  const setHandsfree = vi.spyOn(session, 'setHandsfree')
  onTestFinished(() => session.dispose())
  return {
    unlock,
    setHandsfree,
    element: (
      <PodSpeechProvider value={{ session, unlock }}>
        <PodSpeechToggle />
      </PodSpeechProvider>
    )
  }
}

async function mountWebToggle() {
  const speech = speechToggle()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await act(async () => root.render(speech.element))
  const toggle = container.querySelector<HTMLElement>('[role="switch"]')
  if (!toggle) {
    throw new Error('Missing the hands-free switch')
  }
  act(() => toggle.focus())
  return { ...speech, toggle, container }
}

async function pressKey(toggle: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  await act(async () => {
    toggle.dispatchEvent(down)
    toggle.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
  })
  return down
}

it('sets aria-checked and toggles once for each Space, Enter and click', async () => {
  const { toggle, container, setHandsfree, unlock } = await mountWebToggle()
  const bubble = vi.fn()
  document.addEventListener('keydown', bubble)
  onTestFinished(() => document.removeEventListener('keydown', bubble))

  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect((await pressKey(toggle, ' ')).defaultPrevented).toBe(true)
  expect(bubble).not.toHaveBeenCalled()
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  await pressKey(toggle, ' ')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  await pressKey(toggle, 'Enter')
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(setHandsfree.mock.calls).toEqual([[true], [false], [true], [false]])
  expect(unlock).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(toggle)
  expect(container.querySelector('[role="switch"]')).toBe(toggle)
})

it('ignores other keys, composition, modifiers, repeats and activation on an aria-disabled switch', async () => {
  const { toggle, setHandsfree, unlock } = await mountWebToggle()
  await pressKey(toggle, 'Escape')
  for (const init of [
    { isComposing: true },
    { keyCode: 229 },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { repeat: true }
  ]) {
    await pressKey(toggle, ' ', init)
    await pressKey(toggle, 'Enter', init)
  }
  toggle.setAttribute('aria-disabled', 'true')
  await pressKey(toggle, ' ')
  await pressKey(toggle, 'Enter')
  expect(setHandsfree).not.toHaveBeenCalled()
  expect(unlock).not.toHaveBeenCalled()
  expect(toggle.getAttribute('aria-checked')).toBe('false')
})

it('uses the native switch role and checked state on Android', async () => {
  const { element } = speechToggle()
  platform.OS = 'android'
  let tree: ReactTestRenderer | undefined
  onTestFinished(async () => {
    await act(async () => tree?.unmount())
    platform.OS = 'web'
  })
  await act(async () => {
    tree = create(element)
  })
  const toggle = tree?.root.findByType(Pressable)
  expect(toggle?.props.accessibilityRole).toBe('switch')
  expect(toggle?.props.accessibilityState).toEqual({ checked: false })
  expect(toggle?.props['aria-checked']).toBeUndefined()
  expect(toggle?.props.onKeyDownCapture).toBeUndefined()
  await act(async () => toggle?.props.onPress())
  expect(toggle?.props.accessibilityState).toEqual({ checked: true })
})
