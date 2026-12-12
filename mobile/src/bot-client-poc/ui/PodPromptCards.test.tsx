// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text } from 'react-native'
import { expect, it, vi } from 'vitest'
import { podPromptAnsweredLocally } from '../core/pod-ask-answer'
import type { PodAskMessage } from '../core/pod-chat-model'
import { PodAskCard, type PodAskCardHandlers } from './PodPromptCards'

vi.mock('react-native', () => vi.importActual<typeof import('react-native')>('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({}))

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
