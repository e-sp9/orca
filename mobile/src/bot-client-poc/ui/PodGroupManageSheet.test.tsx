// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { podDemoGroups } from '../adapters/mock-pod-chat-demo-organize'
import { PodGroupManageSheet } from './PodGroupManageSheet'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('../../platform/keyboard/keyboard-occlusion', () =>
  vi.importActual('../../platform/keyboard/keyboard-occlusion.web')
)

it.each(['save', 'cancel'])('returns focus to the same section after %s', async (action) => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const groups = podDemoGroups()
  const render = (nextGroups = groups) =>
    act(async () =>
      root.render(
        <PodGroupManageSheet
          groups={nextGroups}
          bots={[]}
          topInset={0}
          bottomInset={0}
          origin={null}
          onClose={() => {}}
          onChange={() => {}}
          onCreate={() => false}
        />
      )
    )
  const element = (id: string) => {
    const target = container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (!target) {
      throw new Error(`Missing ${id}`)
    }
    return target
  }

  try {
    await render()
    await vi.waitFor(() => expect(document.activeElement).toBe(element('pod-sheet-groups-close')))

    await act(async () => element('pod-group-rename-demo-dev').click())
    expect(document.activeElement).toBe(element('pod-group-edit-input'))
    const finish = element(`pod-group-edit-${action}`)
    await act(async () => {
      finish.focus()
      finish.click()
    })
    expect(document.activeElement).toBe(element('pod-group-rename-demo-dev'))

    const close = element('pod-sheet-groups-close')
    await act(async () => close.focus())
    await render(podDemoGroups())
    expect(document.activeElement).toBe(close)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
