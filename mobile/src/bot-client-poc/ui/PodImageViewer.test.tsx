// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import { PodImageViewer } from './PodImageViewer'

vi.mock('./pod-press-keys', () => vi.importActual('./pod-press-keys.web'))

it('consumes Space on the zoom button and toggles once per press', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await act(async () => root.render(<PodImageViewer uri="#chart" name="chart.png" />))
  const image = container.querySelector('img[role="button"]')
  if (!(image instanceof HTMLImageElement)) {
    throw new Error('Missing the image zoom button')
  }
  image.focus()

  const space = async (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: ' ',
      bubbles: true,
      cancelable: true,
      ...init
    })
    await act(async () => image.dispatchEvent(event))
    return event.defaultPrevented
  }

  expect(image.style.width).toBe('100%')
  expect(await space()).toBe(true)
  expect(image.style.width).toBe('200%')
  expect(await space({ repeat: true })).toBe(true)
  expect(image.style.width).toBe('200%')
  expect(await space()).toBe(true)
  expect(image.style.width).toBe('100%')

  for (const init of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }]) {
    expect(await space(init)).toBe(false)
    expect(image.style.width).toBe('100%')
  }
})
