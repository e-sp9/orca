// @vitest-environment happy-dom
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, TextInput, Text } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { demoCardsBot } from '../adapters/mock-pod-chat-demo-cards'
import {
  podAnswerSettled,
  podAnswerSubmitting,
  type PodLocalAnswers
} from '../core/pod-answer-state'
import type { PodMessage } from '../core/pod-chat-model'
import { PodWaitingDock } from './PodWaitingDock'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('expo-clipboard', () => ({}))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})
const demo = demoCardsBot(1000000).chats[0].messages
const ask = demo.find((m) => m.id === 'e11')!
const approval = demo.find((m) => m.id === 'e10')!
const toggle = 'pod-waiting-toggle'
const button = (id: string) =>
  tree?.root.findAllByType(Pressable).find((n) => n.props.testID === id)
const press = (id: string) => act(() => button(id)!.props.onPress())
const expanded = () => button(toggle)?.props.accessibilityState.expanded
function render(messages: PodMessage[], searchId: string | null = null, answers?: PodLocalAnswers) {
  const dock = (
    <PodWaitingDock
      messages={messages}
      handlers={{
        answers,
        onAnswer: () => {},
        loadImage: async () => null,
        onOpenImage: () => {},
        onOpenVisual: () => {}
      }}
      maxHeight={480}
      onHeight={() => {}}
      searchId={searchId}
      searchStep={0}
      searchQuery=""
      elsewhere={{ count: 2, preview: 'Elsewhere', onPress: () => {} }}
    />
  )
  act(() => {
    if (tree) {
      tree.update(dock)
    } else {
      tree = create(dock)
    }
  })
}
it('keeps choices and text while folded and selects a new question without expanding', () => {
  render([ask])
  expect(expanded()).toBe(true)
  press('pod-choice-e11-A')
  press('pod-ask-other-e11-dinner')
  const field = () =>
    tree!.root
      .findAllByType(TextInput)
      .find((n) => n.props.testID === 'pod-ask-other-input-e11-dinner')!
  act(() => field().props.onChangeText('more'))
  press(toggle)
  expect(expanded()).toBe(false)
  expect(button(toggle)?.props.accessibilityLabel).toBe(
    'Needs you 1 件。夕食で用意するものを選んでください。開く'
  )
  expect(tree!.root.findAll((n) => n.props.style?.display === 'none').length).toBeGreaterThan(0)
  render([approval, ask])
  expect(expanded()).toBe(false)
  expect(button(toggle)?.props.accessibilityLabel).toContain('2 件。')
  press(toggle)
  press('pod-next-prompt')
  expect(expanded()).toBe(true)
  expect(field().props.value).toBe('more')
  expect(button('pod-choice-e11-A')?.props.accessibilityState.checked).toBe(true)
})
it('keeps the period in a folded approval description', () => {
  if (approval.kind !== 'approval') {
    throw new Error('Missing demo approval')
  }
  render([{ ...approval, title: '' }])
  press(toggle)
  expect(button(toggle)?.props.accessibilityLabel).toBe(
    'Needs you 1 件。湖畔のロッジを前提にした 1 日の流れです。開く'
  )
})
it.each(['？', '！', '?', '!', '.'])(
  'keeps terminal punctuation %s in a folded question with multiple prompts',
  (mark) => {
    if (ask.kind !== 'ask') {
      throw new Error('Missing demo question')
    }
    const question = `集合時間はどうしますか${mark}`
    render([{ ...ask, questions: [{ ...ask.questions[1], question }] }, approval])
    press(toggle)
    expect(button(toggle)?.props.accessibilityLabel).toBe(`Needs you 2 件。${question}開く`)
  }
)
it('retains decline feedback, reveals search hits and resets after the last prompt leaves', () => {
  render([approval])
  press('pod-approval-deny-e10')
  act(() => tree!.root.findByType(TextInput).props.onChangeText('change'))
  press(toggle)
  press(toggle)
  expect(tree!.root.findByType(TextInput).props.value).toBe('change')
  press(toggle)
  render([approval], approval.id)
  expect(expanded()).toBe(true)
  press(toggle)
  render([])
  expect(button(toggle)).toBeUndefined()
  expect(button('pod-needs-elsewhere')).toBeDefined()
  render([ask])
  expect(expanded()).toBe(true)
})
it.each(['rejected', 'unknown'] as const)('reveals a %s answer while folded', (status) => {
  if (ask.kind !== 'ask') {
    throw new Error('Missing question')
  }
  const sending = podAnswerSubmitting(new Map(), ask, { optionIds: {} })
  render([ask], null, sending)
  press(toggle)
  render(
    [ask],
    null,
    podAnswerSettled(
      sending,
      ask.id,
      status === 'unknown' ? { status } : { status, message: 'Try again' },
      1
    )
  )
  expect(expanded()).toBe(true)
  expect(
    tree!.root
      .findAllByType(Text)
      .some(
        (n) => n.props.children === 'Try again' || String(n.props.children).includes('届いたか')
      )
  ).toBe(true)
})
