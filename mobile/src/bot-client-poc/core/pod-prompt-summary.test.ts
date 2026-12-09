import { describe, expect, it } from 'vitest'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskOption,
  PodItemAskMessage
} from './pod-chat-model'
import { POD_SETTLED_LABEL, podSettledSummary } from './pod-prompt-summary'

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
    revision: 2,
    state: 'answered',
    answered: { venue: ['lake'] },
    at: null,
    questions: [
      {
        id: 'venue',
        question: '**会場**はどれにしますか？',
        header: null,
        multiSelect: false,
        allowsFreeText: true,
        skippable: false,
        options: [option('lake', '湖畔'), option('station', '駅前'), option('online', 'オンライン')]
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
    revision: 2,
    title: 'メールを送信する',
    toolName: 'mail send',
    detail: 'to: someone@example.com',
    detailProse: false,
    options: [option('allow', '承認する', 'allow'), option('reject', '差し戻す', 'deny')],
    declineTakesFeedback: true,
    state: 'answered',
    selectedOptionId: 'allow',
    at: null,
    ...extra
  }
}

describe('podSettledSummary', () => {
  it('folds an answered card to its question and the choice, behind its key', () => {
    expect(podSettledSummary(ask())).toEqual({
      status: 'answered',
      heading: { text: '**会場**はどれにしますか？', markdown: true },
      lines: [[{ text: 'A 湖畔', markdown: true }]]
    })
    expect(POD_SETTLED_LABEL.answered).toBe('回答済み')
  })

  it('reads several choices and the typed words of one question as one line, a line per question', () => {
    const first = ask().questions[0]!
    const card = ask({
      questions: [
        { ...first, multiSelect: true },
        { ...first, id: 'time', question: '集合時間は？', options: [option('nine', '9:00')] },
        { ...first, id: 'skipped', question: '持ち物は？' }
      ],
      answered: { venue: ['online', 'lake'], time: ['nine'], skipped: [] },
      answeredText: { venue: ' **別館**も ' }
    })
    expect(podSettledSummary(card).lines).toEqual([
      [
        { text: 'A 湖畔', markdown: true },
        { text: 'C オンライン', markdown: true },
        // Your own words, shown exactly as typed.
        { text: '**別館**も', markdown: false }
      ],
      [{ text: 'A 9:00', markdown: true }]
    ])
  })

  it('shows no answer for a card the host does not say the choice of, or a cancelled one', () => {
    expect(podSettledSummary(ask({ answered: {} })).lines).toEqual([])
    expect(podSettledSummary(ask({ state: 'cancelled' }))).toMatchObject({
      status: 'cancelled',
      lines: []
    })
  })

  it("heads a Bot item's card with the item's number and title, as plain words", () => {
    const item: PodItemAskMessage = {
      ...ask(),
      kind: 'item-ask',
      itemUid: 'u',
      itemNumber: 12,
      itemTitle: '移行の*タイミング*',
      chatId: null,
      askId: 'e1',
      context: null,
      lines: [],
      openLines: [],
      images: []
    }
    expect(podSettledSummary(item)).toMatchObject({
      status: 'answered',
      heading: { text: '#12 移行の*タイミング*', markdown: false },
      lines: [[{ text: 'A 湖畔', markdown: true }]]
    })
  })

  it('folds an approval to its decision and tool, and a decline to its reason as well', () => {
    expect(podSettledSummary(approval())).toEqual({
      status: 'approved',
      heading: { text: 'メールを送信する', markdown: true },
      lines: [[{ text: '承認する · mail send', markdown: false }]]
    })
    const declined = approval({ selectedOptionId: 'reject', feedback: ' 人数が決まってから ' })
    expect(podSettledSummary(declined)).toMatchObject({
      status: 'declined',
      lines: [
        [{ text: '差し戻す · mail send', markdown: false }],
        [{ text: '人数が決まってから', markdown: false }]
      ]
    })
    expect(POD_SETTLED_LABEL.declined).toBe('差し戻し')
  })

  it('keeps an approval without a tool, an unknown choice or a cancel to what it knows', () => {
    expect(podSettledSummary(approval({ toolName: null })).lines).toEqual([
      [{ text: '承認する', markdown: false }]
    ])
    expect(podSettledSummary(approval({ selectedOptionId: null, toolName: null }))).toMatchObject({
      status: 'processed',
      lines: []
    })
    expect(podSettledSummary(approval({ state: 'cancelled', feedback: 'x' }))).toMatchObject({
      status: 'cancelled',
      lines: []
    })
  })
})

it('keeps the Stop label and reserves approval for an allow intent', () => {
  const stop = {
    ...approval().options[0]!,
    id: 'cancel',
    label: 'Stop',
    intent: 'neutral' as const
  }
  expect(
    podSettledSummary(approval({ toolName: null, selectedOptionId: 'cancel', options: [stop] }))
  ).toMatchObject({ status: 'stopped', lines: [[{ text: 'Stop', markdown: false }]] })
  expect(
    podSettledSummary(approval({ toolName: null, selectedOptionId: 'old-decision' }))
  ).toMatchObject({ status: 'processed', lines: [[{ text: 'old-decision', markdown: false }]] })
})
