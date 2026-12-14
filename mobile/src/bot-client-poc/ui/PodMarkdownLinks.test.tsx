// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PodMarkdown } from './PodMarkdown'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }))
vi.mock('./pod-markdown-link-key', () => vi.importActual('./pod-markdown-link-key.web'))

const markdown =
  'Read **[Inline](https://example.com/inline)** here.\n\n[Standalone](https://example.com/standalone)'
const container = document.createElement('div')
const open = vi.spyOn(window, 'open').mockReturnValue(null)
const parentKeyDown = vi.fn()
let root: ReturnType<typeof createRoot>

beforeEach(async () => {
  open.mockClear()
  parentKeyDown.mockClear()
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <div onKeyDown={parentKeyDown}>
        <PodMarkdown text={markdown} />
      </div>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function focusLink(label: string): HTMLElement {
  const link = Array.from(container.querySelectorAll<HTMLElement>('[role="link"]')).find(
    (node) => node.textContent === label
  )
  if (!link) {
    throw new Error(`Missing link: ${label}`)
  }
  expect(link.tabIndex).toBe(0)
  act(() => link.focus())
  expect(document.activeElement).toBe(link)
  return link
}

function pressEnter(link: HTMLElement, init: KeyboardEventInit = {}) {
  act(() => {
    link.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
    )
    link.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))
  })
}

it.each([
  ['Inline', 'https://example.com/inline'],
  ['Standalone', 'https://example.com/standalone']
])('opens the %s link once per click and once per Enter press', (label, url) => {
  const link = focusLink(label)

  act(() => link.click())
  expect(open).toHaveBeenCalledExactlyOnceWith(url, '_blank', 'noopener')
  open.mockClear()

  pressEnter(link)
  expect(open).toHaveBeenCalledExactlyOnceWith(url, '_blank', 'noopener')
  expect(parentKeyDown).not.toHaveBeenCalled()
})

it.each(['Inline', 'Standalone'])(
  'ignores composing, modified and repeated Enter on %s',
  (label) => {
    const link = focusLink(label)

    for (const init of [
      { isComposing: true },
      { keyCode: 229 },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { repeat: true }
    ]) {
      pressEnter(link, init)
    }

    expect(open).not.toHaveBeenCalled()
    expect(parentKeyDown).not.toHaveBeenCalled()
  }
)
