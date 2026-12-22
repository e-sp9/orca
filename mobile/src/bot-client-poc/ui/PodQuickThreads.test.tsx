// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { demoReleaseThreads } from '../adapters/mock-pod-chat-demo-threads'
import { PodQuickThreads } from './PodQuickThreads'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('./pod-context-menu', () => vi.importActual('./pod-context-menu.web'))
vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))

const threads = demoReleaseThreads(0).map(({ thread }) => thread)
const notes = threads.find(({ chatId }) => chatId === 'release:notes')
const container = document.createElement('div')
const pick = vi.fn()
const actions = vi.fn()
let root: ReturnType<typeof createRoot>

beforeEach(async () => {
  pick.mockClear()
  actions.mockClear()
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <PodQuickThreads
        compact
        top={0}
        threads={threads}
        pastCount={0}
        current={null}
        counts={null}
        creating={false}
        onPick={pick}
        onActions={actions}
        onNew={vi.fn()}
      />
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function focusNotesTab(): HTMLElement {
  const tab = container.querySelector<HTMLElement>(
    '[role="tab"][data-testid="pod-quick-release:notes"]'
  )
  if (!tab) {
    throw new Error('Missing the notes tab')
  }
  act(() => tab.focus())
  expect(document.activeElement).toBe(tab)
  return tab
}

function keyPress(tab: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => {
    tab.dispatchEvent(down)
    tab.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
  })
  return down
}

it('picks the focused tab once with Space and cancels the default scroll', () => {
  const down = keyPress(focusNotesTab(), ' ')

  expect(pick).toHaveBeenCalledExactlyOnceWith(notes)
  expect(down.defaultPrevented).toBe(true)
  expect(actions).not.toHaveBeenCalled()
})

it('ignores composing, modified and repeated Space', () => {
  const tab = focusNotesTab()
  for (const init of [
    { isComposing: true },
    { keyCode: 229 },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { repeat: true }
  ]) {
    expect(keyPress(tab, ' ', init).defaultPrevented).toBe(false)
  }

  expect(pick).not.toHaveBeenCalled()
  expect(actions).not.toHaveBeenCalled()
})

it('keeps Enter and click for selection and context-menu gestures for actions', () => {
  const tab = focusNotesTab()

  keyPress(tab, 'Enter')
  act(() => tab.click())
  expect(pick.mock.calls).toEqual([[notes], [notes]])
  expect(actions).not.toHaveBeenCalled()

  const rightClick = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })
  act(() => tab.dispatchEvent(rightClick))
  expect(rightClick.defaultPrevented).toBe(true)
  expect(keyPress(tab, 'F10', { shiftKey: true }).defaultPrevented).toBe(true)
  expect(actions.mock.calls).toEqual([
    [notes, tab],
    [notes, tab]
  ])
  expect(pick).toHaveBeenCalledTimes(2)
})
