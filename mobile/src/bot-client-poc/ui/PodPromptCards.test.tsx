import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { POD_APPROVAL_DECISION } from '../core/pod-ask-answer'
import type { PodApprovalMessage, PodAskMessage, PodAskOption } from '../core/pod-chat-model'
import { PodApprovalCard, PodAskCard } from './PodPromptCards'

vi.mock('react-native', () => ({
  Image: 'img',
  Linking: {},
  Platform: { select: (options: { default: string }) => options.default },
  Pressable: 'button',
  ScrollView: 'div',
  StyleSheet: {
    create: (styles: unknown) => styles,
    flatten: (style: unknown) =>
      Array.isArray(style) ? Object.assign({}, ...style.flat(9).filter(Boolean)) : style
  },
  Text: 'span',
  TextInput: 'input',
  View: 'div'
}))
vi.mock('react-native-svg', () => ({
  default: 'svg',
  Circle: 'circle',
  Defs: 'defs',
  LinearGradient: 'linearGradient',
  Path: 'path',
  Rect: 'rect',
  Stop: 'stop'
}))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

const option = (id: string, label: string, intent: PodAskOption['intent'] = 'neutral') => ({
  id,
  label,
  description: null,
  recommended: false,
  intent
})

function ask(extra: Partial<PodAskMessage> = {}): PodAskMessage {
  return {
    kind: 'ask',
    id: 'q',
    itemId: 'q',
    revision: 1,
    state: 'pending',
    answered: {},
    at: null,
    questions: [
      {
        id: 'venue',
        question: '会場はどれにしますか？',
        header: null,
        multiSelect: false,
        allowsFreeText: true,
        skippable: false,
        options: [option('lake', '湖畔'), option('station', '駅前')]
      }
    ],
    ...extra
  }
}

function approval(extra: Partial<PodApprovalMessage> = {}): PodApprovalMessage {
  return {
    kind: 'approval',
    id: 'p',
    itemId: 'p',
    revision: 1,
    title: 'メールを送信する',
    toolName: 'mail send',
    detail: 'to: someone@example.com',
    detailProse: false,
    options: [option('allow', '承認する', 'allow'), option('reject', '差し戻す', 'deny')],
    declineTakesFeedback: true,
    state: 'pending',
    selectedOptionId: null,
    at: null,
    ...extra
  }
}

const handlers = (onAnswer = vi.fn()) => ({
  onAnswer,
  loadImage: async () => null,
  onOpenImage: () => {}
})

/** The host element (a mocked `button`, `input` or `div`) drawn with this test id. */
function byId(id: string): ReactTestInstance | undefined {
  return tree?.root.findAll((node) => typeof node.type === 'string' && node.props.testID === id)[0]
}

function press(id: string): void {
  const target = byId(id)
  expect(target, id).toBeDefined()
  act(() => (target!.props.onPress as () => void)())
}

/** Every string drawn, in order. */
function words(): string {
  return JSON.stringify(tree?.toJSON())
}

it('trims a waiting card to its question and choices: no field, no send button until needed', () => {
  const onAnswer = vi.fn()
  act(() => {
    tree = create(<PodAskCard message={ask()} handlers={handlers(onAnswer)} />)
  })
  expect(words()).toContain('会場はどれにしますか？')
  expect(words()).not.toContain('要確認')
  expect(tree!.root.findAllByType('input' as never)).toHaveLength(0)
  expect(byId('pod-ask-submit-q')).toBeUndefined()

  // The quiet last row opens the field; typed words bring the send button.
  press('pod-ask-other-q-venue')
  const field = byId('pod-ask-other-input-q-venue')
  expect(field).toBeDefined()
  expect(byId('pod-ask-submit-q')).toBeUndefined()
  act(() => (field!.props.onChangeText as (text: string) => void)('別館で'))
  press('pod-ask-submit-q')
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'q' }), {
    optionIds: {},
    freeText: { venue: '別館で' }
  })
})

it('answers a single question on one tap, as before', () => {
  const onAnswer = vi.fn()
  act(() => {
    tree = create(<PodAskCard message={ask()} handlers={handlers(onAnswer)} />)
  })
  press('pod-choice-q-B')
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'q' }), {
    optionIds: { venue: ['station'] }
  })
})

it('collects the picks of a card with several questions and sends them together', () => {
  const onAnswer = vi.fn()
  const first = ask().questions[0]!
  const card = ask({
    questions: [
      { ...first, multiSelect: true, allowsFreeText: false },
      { ...first, id: 'time', allowsFreeText: false, options: [option('nine', '9:00')] }
    ]
  })
  act(() => {
    tree = create(<PodAskCard message={card} handlers={handlers(onAnswer)} />)
  })
  expect(byId('pod-ask-submit-q')).toBeUndefined()
  press('pod-choice-q-A')
  press('pod-choice-q-B')
  press('pod-choice-q-A')
  press('pod-choice-q-time-A')
  expect(words()).toContain('2 / 2 問に回答')
  press('pod-ask-submit-q')
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'q' }), {
    optionIds: { venue: ['station'], time: ['nine'] },
    freeText: {}
  })
})

it('folds an answered card to a summary and opens its choices on a tap', () => {
  const answered = ask({
    state: 'answered',
    answered: { venue: ['lake'] },
    answeredText: { venue: '別館も' }
  })
  act(() => {
    tree = create(<PodAskCard message={answered} handlers={handlers()} />)
  })
  expect(words()).toContain('回答済み')
  expect(words()).toContain('A 湖畔')
  expect(words()).toContain('別館も')
  // Folded: the choice that was not taken is not drawn.
  expect(words()).not.toContain('駅前')
  expect(byId('pod-settled-toggle-q')?.props.accessibilityState).toEqual({ expanded: false })

  press('pod-settled-toggle-q')
  expect(words()).toContain('駅前')
  expect(byId('pod-choice-q-A')?.props.disabled).toBe(true)
  expect(byId('pod-settled-toggle-q')?.props.accessibilityState).toEqual({ expanded: true })
  press('pod-settled-toggle-q')
  expect(words()).not.toContain('駅前')
})

it('puts an approval in one card: a one-line head, its body, and the actions at the foot', () => {
  const onAnswer = vi.fn()
  act(() => {
    tree = create(<PodApprovalCard message={approval()} onAnswer={onAnswer} />)
  })
  expect(words()).toContain('実行の承認')
  expect(words()).toContain('mail send')
  expect(words()).toContain('承認待ち')
  expect(words()).not.toContain('承認ドラフト')
  press('pod-approval-allow-p')
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), {
    optionIds: { [POD_APPROVAL_DECISION]: ['allow'] }
  })
})

it('asks for the reason of a decline that carries one, and sends it', () => {
  const onAnswer = vi.fn()
  act(() => {
    tree = create(<PodApprovalCard message={approval()} onAnswer={onAnswer} />)
  })
  press('pod-approval-deny-p')
  expect(onAnswer).not.toHaveBeenCalled()
  const field = tree!.root.findAllByType('input' as never)[0]
  act(() => (field!.props.onChangeText as (text: string) => void)('人数が決まってから'))
  press('pod-approval-decline-send-p')
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), {
    optionIds: { [POD_APPROVAL_DECISION]: ['reject'] },
    feedback: '人数が決まってから'
  })
})

it('folds a settled approval to its decision, with the plan or command behind a tap', () => {
  const declined = approval({
    state: 'answered',
    selectedOptionId: 'reject',
    feedback: '人数が決まってから'
  })
  act(() => {
    tree = create(<PodApprovalCard message={declined} onAnswer={vi.fn()} />)
  })
  expect(words()).toContain('差し戻し')
  expect(words()).toContain('人数が決まってから')
  expect(words()).not.toContain('to: someone@example.com')
  expect(byId('pod-approval-allow-p')).toBeUndefined()
  press('pod-settled-toggle-p')
  expect(words()).toContain('to: someone@example.com')
})

it('leaves a settled approval with nothing behind it as a plain summary, not a button', () => {
  const bare = approval({ state: 'answered', selectedOptionId: 'allow', detail: null })
  act(() => {
    tree = create(<PodApprovalCard message={bare} onAnswer={vi.fn()} />)
  })
  expect(words()).toContain('承認済み')
  expect(byId('pod-settled-toggle-p')).toBeUndefined()
})
