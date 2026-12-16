// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PodMarkdown } from './PodMarkdown'
import { PodMediaContext, type MediaActions } from './PodMediaCards'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }))
vi.mock('./pod-markdown-link-key', () => vi.importActual('./pod-markdown-link-key.web'))

const markdown = [
  'Read **[Inline](https://example.com/inline)** here.',
  '[Standalone](https://example.com/standalone)',
  'See the [Image](/tmp/chart.png) and [Report](/tmp/report.html).'
].join('\n\n')
const container = document.createElement('div')
const open = vi.spyOn(window, 'open').mockReturnValue(null)
const openImage = vi.fn()
const openVisual = vi.fn()
const loadImage: MediaActions['loadImage'] = async () => null
const mediaActions: MediaActions = { onOpenImage: openImage, onOpenVisual: openVisual, loadImage }
const parentClick = vi.fn()
const parentKeyDown = vi.fn()
let root: ReturnType<typeof createRoot>

beforeEach(async () => {
  open.mockClear()
  openImage.mockClear()
  openVisual.mockClear()
  parentClick.mockClear()
  parentKeyDown.mockClear()
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <div onClick={parentClick} onKeyDown={parentKeyDown}>
        <PodMediaContext.Provider value={mediaActions}>
          <PodMarkdown text={markdown} />
        </PodMediaContext.Provider>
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

it.each([
  ['Image', openImage, { path: '/tmp/chart.png', name: 'chart.png', previewUri: null, loadImage }],
  [
    'Report',
    openVisual,
    {
      kind: 'visual',
      id: 'linked',
      file: 'report.html',
      title: 'report.html',
      source: { kind: 'file', path: '/tmp/report.html' },
      at: null
    }
  ]
] as const)(
  'opens the %s attachment once per click and once per Enter press',
  (label, openMedia, media) => {
    const link = focusLink(label)

    act(() => link.click())
    expect(openMedia).toHaveBeenCalledExactlyOnceWith(media, expect.anything())
    openMedia.mockClear()

    pressEnter(link)
    expect(openMedia).toHaveBeenCalledExactlyOnceWith(media, expect.anything())
    expect(parentClick).not.toHaveBeenCalled()
    expect(parentKeyDown).not.toHaveBeenCalled()
  }
)

it.each(['Inline', 'Standalone', 'Image', 'Report'])(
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
    expect(openImage).not.toHaveBeenCalled()
    expect(openVisual).not.toHaveBeenCalled()
    expect(parentClick).not.toHaveBeenCalled()
    expect(parentKeyDown).not.toHaveBeenCalled()
  }
)
