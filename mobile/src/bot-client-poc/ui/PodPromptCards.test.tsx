// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text, TextInput } from 'react-native'
import { expect, it, vi } from 'vitest'
import { podPromptAnsweredLocally } from '../core/pod-ask-answer'
import type { PodAskMessage, PodAskOption, PodApprovalMessage } from '../core/pod-chat-model'
import {
  podAnswerSubmitting,
  podAnswerSettled,
  podReopenUnlanded,
  podAnsweredHere
} from '../core/pod-answer-state'
import { podChatRows } from '../core/pod-timeline'
import { PodApprovalCard, PodAskCard, type PodAskCardHandlers } from './PodPromptCards'
import { PodSettledCard } from './PodSettledCard'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({}))

it('announces the settled card as displayed and exposes its expanded state on the web', () => {
  const message: PodAskMessage = {
    kind: 'ask',
    id: 'venue',
    itemId: 'venue',
    revision: 1,
    at: null,
    state: 'answered',
    answered: { venue: ['lake'] },
    answeredText: { venue: '**別館**も' },
    questions: [
      {
        id: 'venue',
        question: '**会場**はどこにしますか？',
        header: null,
        multiSelect: false,
        allowsFreeText: true,
        skippable: false,
        options: [
          { id: 'lake', label: '`湖畔`', description: null, recommended: false, intent: 'neutral' }
        ]
      }
    ]
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  try {
    act(() =>
      root.render(
        <PodSettledCard message={message} testID="settled-venue">
          <Text>詳細</Text>
        </PodSettledCard>
      )
    )
    const button = container.querySelector<HTMLElement>('[role="button"]')
    if (!button) {
      throw new Error('Expected the settled card toggle')
    }
    expect
      .soft(button.getAttribute('aria-label'))
      .toBe('会場はどこにしますか？、回答済み、A 湖畔、**別館**も、詳細を開く')
    expect.soft(button.getAttribute('aria-expanded')).toBe('false')
    act(() => button.click())
    expect.soft(button.getAttribute('aria-expanded')).toBe('true')
    act(() => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('false')
  } finally {
    act(() => root.unmount())
    container.remove()
  }
})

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
    expect(toggle?.props.accessibilityState).toEqual({ expanded: false })
    expect(emptyLabels()).toHaveLength(0)
    act(() => toggle?.props.onPress())
    expect(pressable('pod-settled-toggle-q')?.props.accessibilityState).toEqual({ expanded: true })
    expect(emptyLabels()).toHaveLength(1)
  } finally {
    act(() => tree?.unmount())
  }
})

it('restores selected options and untrimmed text when an uncertain answer reopens', () => {
  const question = {
    header: null,
    multiSelect: true,
    allowsFreeText: true,
    skippable: false,
    options: [
      { id: 'a', label: 'First', description: null, recommended: false, intent: 'neutral' as const }
    ]
  }
  const prompt: PodAskMessage = {
    id: 'ask',
    kind: 'ask',
    itemId: 'ask',
    revision: 1,
    at: null,
    state: 'pending',
    answered: {},
    questions: [
      { ...question, id: 'one', question: 'One' },
      { ...question, id: 'two', question: 'Two' }
    ]
  }
  const sending = podAnswerSubmitting(new Map(), prompt, {
    optionIds: { one: ['a'] },
    freeText: { two: '  second answer  ' }
  })
  const unknown = podAnswerSettled(sending, prompt.id, { status: 'unknown' }, 2)
  for (const pending of [sending, unknown]) {
    const rows = podChatRows([...podAnsweredHere(pending).values()], 0)
    expect(rows.waiting.map((row) => row.id)).toEqual(['ask'])
    expect(rows.entries).toEqual([])
  }
  const { answers } = podReopenUnlanded(unknown, { startedSeq: 3, messages: [prompt] })
  const handlers = {
    answers,
    onAnswer: () => {},
    loadImage: async () => null,
    onOpenImage: () => {}
  }
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<PodAskCard message={prompt} handlers={handlers} />)
  })
  try {
    const choice = tree.root
      .findAllByType(Pressable)
      .find((button) => button.props.testID === 'pod-choice-ask-A')
    expect(choice?.props.accessibilityState).toEqual({ checked: true, disabled: false })
    expect(tree.root.findByType(TextInput).props.value).toBe('  second answer  ')
  } finally {
    act(() => tree.unmount())
  }
})

it('restores a rejected decline with the original reason ready to edit', () => {
  const prompt: PodApprovalMessage = {
    id: 'plan',
    kind: 'approval',
    itemId: 'plan',
    revision: 1,
    at: null,
    state: 'pending',
    title: 'Plan',
    toolName: null,
    detail: null,
    detailProse: true,
    selectedOptionId: null,
    declineTakesFeedback: true,
    options: [{ id: 'no', label: 'Decline', description: null, recommended: false, intent: 'deny' }]
  }
  const sending = podAnswerSubmitting(new Map(), prompt, {
    optionIds: { decision: ['no'] },
    feedback: '  check again  '
  })
  const answers = podAnswerSettled(
    sending,
    prompt.id,
    { status: 'rejected', message: 'Try again' },
    2
  )
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<PodApprovalCard message={prompt} answers={answers} onAnswer={() => {}} />)
  })
  try {
    expect(tree.root.findByType(TextInput).props.value).toBe('  check again  ')
    expect(tree.root.findByType(TextInput).props.editable).toBe(true)
    expect(tree.root.findAllByType(Text).some((text) => text.props.children === 'Try again')).toBe(
      true
    )
  } finally {
    act(() => tree.unmount())
  }
})
