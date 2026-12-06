import { describe, expect, it } from 'vitest'
import { botItemAnswersText } from '../../../../src/shared/bots/bot-item-answer-lines'
import type { BotItemQuestionShape } from '../../../../src/shared/bots/bot-item-ask'
import { podAnswerRequest, podAskAnswersOnTap, podTapPick } from './pod-ask-answer'
import { podItemAnswerComment, podItemAskMessage } from './pod-item-ask'

const item = {
  uid: 'u-7',
  number: 7,
  title: 'Pick a launch day',
  chat: { id: 'c1' }
}

const oneQuestion: BotItemQuestionShape = {
  body: 'Staging is ready.',
  decisions: [
    {
      question: 'When do we ship?',
      replies: [
        { label: 'Tonight', detail: 'quiet hours', recommended: true },
        { label: 'Tomorrow', recommended: false }
      ]
    }
  ]
}

const twoQuestions: BotItemQuestionShape = {
  body: '',
  decisions: [
    { question: 'Which region?', replies: [{ label: 'Tokyo', recommended: false }] },
    {
      question: 'Which checks?',
      multi: true,
      replies: [
        { label: 'Smoke', recommended: true },
        { label: 'Load', recommended: false }
      ]
    }
  ]
}

describe('podItemAskMessage', () => {
  it('draws the open lines as A/B/C questions with their detail and recommendation', () => {
    const message = podItemAskMessage(
      item,
      { askId: 'e9', shape: oneQuestion, open: [0], askedAt: 40 },
      [{ path: '/att/a.png', name: 'a.png' }]
    )
    expect(message).toMatchObject({
      kind: 'item-ask',
      id: 'item:u-7:e9',
      itemNumber: 7,
      chatId: 'c1',
      askId: 'e9',
      context: 'Staging is ready.',
      images: [{ path: '/att/a.png', name: 'a.png' }],
      state: 'pending',
      questions: [
        {
          id: '0',
          question: 'When do we ship?',
          multiSelect: false,
          allowsFreeText: true,
          options: [
            { id: '0', label: 'Tonight', description: 'quiet hours', recommended: true },
            { id: '1', label: 'Tomorrow', description: null, recommended: false }
          ]
        }
      ]
    })
    expect(podAskAnswersOnTap(message)).toBe(true)
  })

  it('leaves out lines another comment already answered', () => {
    const message = podItemAskMessage(item, {
      askId: 'e9',
      shape: twoQuestions,
      open: [1],
      askedAt: 40
    })
    expect(message.questions.map((question) => question.id)).toEqual(['1'])
  })
})

describe('podItemAnswerComment', () => {
  it('answers one question with the reply label alone and the official quick-reply request id', () => {
    const message = podItemAskMessage(item, {
      askId: 'e9',
      shape: oneQuestion,
      open: [0],
      askedAt: 40
    })
    expect(podAnswerRequest(message, podTapPick(message, '1'))).toEqual({
      ok: true,
      request: {
        method: 'bots.items.owner.comment',
        fields: {
          item: 'u-7',
          text: 'Tomorrow',
          questionId: 'e9',
          skipped: [],
          requestId: 'needs-you:e9:1'
        }
      }
    })
  })

  it('takes the owner own words, and a stable request id for them', () => {
    const message = podItemAskMessage(item, {
      askId: 'e9',
      shape: oneQuestion,
      open: [0],
      askedAt: 40
    })
    const first = podItemAnswerComment(message, { optionIds: {}, freeText: { '0': 'Friday' } })
    const again = podItemAnswerComment(message, { optionIds: {}, freeText: { '0': 'Friday' } })
    expect(first.ok && first.comment.text).toBe('Friday')
    expect(first.ok && first.comment.requestId).toMatch(/^pod-chat:e9:/)
    expect(first.ok && again.ok && first.comment.requestId === again.comment.requestId).toBe(true)
  })

  it('writes several questions as the shared "Question → answer" lines and skips the open ones left blank', () => {
    const message = podItemAskMessage(item, {
      askId: 'e5',
      shape: twoQuestions,
      open: [0, 1],
      askedAt: 40
    })
    const built = podItemAnswerComment(message, { optionIds: { '1': ['0', '1'] } })
    expect(built).toEqual({
      ok: true,
      comment: expect.objectContaining({
        text: botItemAnswersText(twoQuestions, [null, 'Smoke, Load']),
        skipped: [0],
        questionId: 'e5'
      })
    })
  })

  it('refuses an unknown reply, two picks on a single-choice line, an empty answer and a settled card', () => {
    const message = podItemAskMessage(item, {
      askId: 'e5',
      shape: twoQuestions,
      open: [0, 1],
      askedAt: 40
    })
    expect(podItemAnswerComment(message, { optionIds: { '0': ['9'] } }).ok).toBe(false)
    expect(podItemAnswerComment(message, { optionIds: { '0': ['0', '0'] } }).ok).toBe(false)
    expect(podItemAnswerComment(message, { optionIds: {} }).ok).toBe(false)
    expect(
      podItemAnswerComment({ ...message, state: 'answered' }, { optionIds: { '0': ['0'] } })
    ).toEqual({ ok: false, reason: 'not-pending' })
  })
})
