// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { demoReleaseThreads } from '../adapters/mock-pod-chat-demo-threads'
import { PodThreadRow } from './PodThreadRow'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))

it('picks the focused history row once with Space and passes the row as the focus origin', async () => {
  const now = 0
  const run = demoReleaseThreads(now).find(({ thread }) => thread.chatId === 'release:run-5')
  if (!run) {
    throw new Error('Missing the demo run')
  }
  const { thread } = run
  const onPick = vi.fn()
  const onActions = vi.fn()
  const parentKeyDown = vi.fn()
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.append(container)
  try {
    await act(async () =>
      root.render(
        <div onKeyDown={parentKeyDown}>
          <PodThreadRow
            thread={thread}
            shelf="past"
            badge={null}
            needs={0}
            current={false}
            now={now}
            onPick={onPick}
            onActions={onActions}
          />
        </div>
      )
    )
    const row = container.querySelector<HTMLElement>('[role="radio"]')
    if (!row) {
      throw new Error('Missing the history row')
    }
    await act(async () => row.focus())
    expect(document.activeElement).toBe(row)

    const space = (init: KeyboardEventInit = {}) =>
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, ...init })
    const down = space()
    await act(async () => {
      row.dispatchEvent(down)
      row.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }))
    })
    expect(onPick).toHaveBeenCalledExactlyOnceWith(thread, 'past', row)
    expect(down.defaultPrevented).toBe(true)
    expect(parentKeyDown).not.toHaveBeenCalled()

    await act(async () => {
      for (const init of [
        { repeat: true },
        { isComposing: true },
        { keyCode: 229 },
        { altKey: true },
        { ctrlKey: true },
        { metaKey: true },
        { shiftKey: true }
      ]) {
        row.dispatchEvent(space(init))
      }
      row.setAttribute('aria-disabled', 'true')
      row.dispatchEvent(space())
    })
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onActions).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
