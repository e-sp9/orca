// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text } from 'react-native'
import { expect, it, vi } from 'vitest'
import { podPromptAnsweredLocally } from '../core/pod-ask-answer'
import type { PodAskMessage, PodAskOption } from '../core/pod-chat-model'
import { PodAskCard, type PodAskCardHandlers } from './PodPromptCards'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({}))

it('exposes checked choices while answering and in the expanded receipt', () => {
  const options: PodAskOption[] = [
    { id: 'a', label: 'First', description: null, recommended: false, intent: 'neutral' },
    { id: 'b', label: 'Second', description: null, recommended: false, intent: 'neutral' }
  ]
  const question = {
    header: null,
    options,
    allowsFreeText: false,
    skippable: false
  }
  const prompt: PodAskMessage = {
    kind: 'ask',
    id: 'choices',
    itemId: 'choices',
    revision: 1,
    questions: [
      { ...question, id: 'single', question: 'Pick one', multiSelect: false },
      { ...question, id: 'multi', question: 'Pick several', multiSelect: true }
    ],
    state: 'pending',
    answered: {},
    at: null
  }
  const onAnswer = vi.fn<PodAskCardHandlers['onAnswer']>()
  const handlers = { onAnswer, loadImage: async () => null, onOpenImage: () => {} }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const checked = (role: 'radio' | 'checkbox') =>
    Array.from(container.querySelectorAll(`[role="${role}"]`), (choice) =>
      choice.getAttribute('aria-checked')
    )
  const click = (selector: string) => {
    const target = container.querySelector<HTMLElement>(selector)
    if (!target) {
      throw new Error(`Missing ${selector}`)
    }
    act(() => target.click())
  }

  try {
    act(() => root.render(<PodAskCard message={prompt} handlers={handlers} />))
    expect.soft(checked('radio')).toEqual(['false', 'false'])
    expect.soft(checked('checkbox')).toEqual(['false', 'false'])

    click('[data-testid="pod-choice-choices-A"]')
    click('[data-testid="pod-choice-choices-multi-A"]')
    click('[data-testid="pod-choice-choices-multi-B"]')
    expect.soft(checked('radio')).toEqual(['true', 'false'])
    expect.soft(checked('checkbox')).toEqual(['true', 'true'])

    click('[data-testid="pod-choice-choices-B"]')
    click('[data-testid="pod-choice-choices-multi-A"]')
    expect.soft(checked('radio')).toEqual(['false', 'true'])
    expect.soft(checked('checkbox')).toEqual(['false', 'true'])

    click('[data-testid="pod-ask-submit-choices"]')
    const pick = onAnswer.mock.lastCall?.[1]
    if (!pick) {
      throw new Error('Expected the submitted answer')
    }
    const receipt = podPromptAnsweredLocally(prompt, pick)
    if (receipt.kind !== 'ask') {
      throw new Error('Expected an ask receipt')
    }
    act(() => root.render(<PodAskCard message={receipt} handlers={handlers} />))
    expect(checked('radio')).toEqual([])
    expect(checked('checkbox')).toEqual([])

    click('[data-testid="pod-settled-toggle-choices"]')
    expect.soft(checked('radio')).toEqual(['false', 'true'])
    expect.soft(checked('checkbox')).toEqual(['false', 'true'])
  } finally {
    act(() => root.unmount())
    container.remove()
  }
})

it('enables blank submission and shows its receipt both folded and expanded', () => {
  const prompt: PodAskMessage = {
    kind: 'ask',
    id: 'q',
    itemId: 'q',
    revision: 1,
    questions: [
      {
        id: 'q1',
        question: '入力してください',
        header: null,
        options: [],
        multiSelect: false,
        allowsFreeText: true,
        allowEmpty: true,
        skippable: false
      }
    ],
    state: 'pending',
    answered: {},
    at: null
  }
  const onAnswer = vi.fn<PodAskCardHandlers['onAnswer']>()
  const handlers = { onAnswer, loadImage: async () => null, onOpenImage: () => {} }
  let tree: ReactTestRenderer | undefined
  try {
    act(() => {
      tree = create(<PodAskCard message={prompt} handlers={handlers} />)
    })
    const pressable = (id: string) =>
      tree?.root.findAllByType(Pressable).find((button) => button.props.testID === id)
    const emptyLabels = () =>
      tree?.root.findAllByType(Text).filter((text) => text.props.children === '空の回答')
    const submit = pressable('pod-ask-submit-q')
    expect(submit?.props.disabled).toBe(false)
    act(() => submit?.props.onPress())
    expect(onAnswer).toHaveBeenCalledWith(prompt, { optionIds: {} })
    const receipt = podPromptAnsweredLocally(prompt, { optionIds: {} })
    if (receipt.kind !== 'ask') {
      throw new Error('Expected an ask receipt')
    }
    act(() => tree?.update(<PodAskCard message={receipt} handlers={handlers} />))
    const toggle = pressable('pod-settled-toggle-q')
    expect(toggle?.props.accessibilityLabel).toContain('回答済み、空の回答')
    expect(emptyLabels()).toHaveLength(0)
    act(() => toggle?.props.onPress())
    expect(emptyLabels()).toHaveLength(1)
  } finally {
    act(() => tree?.unmount())
  }
})
