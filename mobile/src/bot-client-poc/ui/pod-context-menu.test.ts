// @vitest-environment happy-dom

import { expect, it, vi } from 'vitest'
import { podContextMenu } from './pod-context-menu.web'

vi.mock('react-native', () => vi.importActual<typeof import('react-native')>('react-native-web'))

it('routes context menu keys from the focused tab to its menu and suppresses the browser menu', () => {
  const tab = document.createElement('button')
  document.body.append(tab)
  tab.focus()
  const opened: unknown[] = []
  const { onKeyDown } = podContextMenu((origin) => opened.push(origin), true)
  if (!onKeyDown) {
    throw new Error('The focused tab has no menu shortcut')
  }
  tab.addEventListener('keydown', onKeyDown)
  const control = new KeyboardEvent('keydown', { key: 'F10', cancelable: true })
  tab.dispatchEvent(control)
  expect(control.defaultPrevented).toBe(false)
  expect(opened).toEqual([])
  const shifted = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, cancelable: true })
  const context = new KeyboardEvent('keydown', { key: 'ContextMenu', cancelable: true })
  for (const event of [shifted, context]) {
    tab.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  }
  expect(opened).toEqual([tab, tab])
  tab.remove()
})
