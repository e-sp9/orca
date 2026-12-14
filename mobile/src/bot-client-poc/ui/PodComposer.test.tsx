// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PodComposer } from './PodComposer'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('../../platform/text-input/text-input-content-height', () =>
  vi.importActual('../../platform/text-input/text-input-content-height.web')
)

function ComposerDraft() {
  const [draft, setDraft] = useState('')
  return (
    <PodComposer
      botName="Bot"
      draftText={draft}
      draftImages={[]}
      sending={false}
      canCompose
      picker="idle"
      onDraftText={setDraft}
      onRemoveImage={() => {}}
      onSend={() => setDraft('')}
      onAttach={() => {}}
    />
  )
}

it('resizes the web textarea as a focused draft grows, shrinks and resets', async () => {
  // Happy DOM has no layout. Model the browser's scrollHeight floor at the field's current height.
  const width = vi.spyOn(HTMLTextAreaElement.prototype, 'clientWidth', 'get').mockReturnValue(220)
  const height = vi
    .spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get')
    .mockImplementation(function (this: HTMLTextAreaElement) {
      const lines = this.value
        .split('\n')
        .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / 22)), 0)
      return Math.max(Number.parseFloat(getComputedStyle(this).height) || 0, lines * 22)
    })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  try {
    await act(async () => root.render(<ComposerDraft />))
    const input = container.querySelector('textarea')
    const send = container.querySelector<HTMLElement>('[data-testid="pod-send"]')
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    if (!input || !send || !setValue) {
      throw new Error('Missing composer controls')
    }
    await act(async () => input.focus())

    const edit = async (value: string, expectedHeight: number) => {
      await act(async () => {
        setValue.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(input.value).toBe(value)
      expect(getComputedStyle(input).height).toBe(`${expectedHeight}px`)
      expect(document.activeElement).toBe(input)
    }

    await edit('first\nsecond\nthird\nfourth\nfifth\nsixth\nseventh', 132)
    await edit('first', 22)
    await edit('first\nsecond\nthird', 66)
    await edit('first\nsecond', 44)
    await edit('', 22)
    await edit('a'.repeat(45), 66)
    await act(async () => send.click())
    expect(input.value).toBe('')
    expect(getComputedStyle(input).height).toBe('22px')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    width.mockRestore()
    height.mockRestore()
  }
})
