import { describe, expect, it } from 'vitest'
import type { PodApprovalMessage, PodAskMessage, PodAskQuestion } from './pod-chat-model'
import {
  POD_APPROVAL_DECISION,
  podAnswerRequest,
  podAskAnswersOnTap,
  podChoiceKey,
  podEditAskDraft,
  podUnansweredRequired,
  podPendingPrompts,
  podPromptAnsweredLocally,
  podTapPick
} from './pod-ask-answer'

const option = (id: string) => ({
  id,
  label: id.toUpperCase(),
  description: null,
  recommended: false,
  intent: 'neutral' as const
})

function question(extra: Partial<PodAskQuestion> = {}): PodAskQuestion {
  return {
    id: 'q1',
    question: 'Which?',
    header: null,
    options: [option('a'), option('b'), option('c')],
    multiSelect: false,
    allowsFreeText: false,
    skippable: false,
    ...extra
  }
}

function ask(extra: Partial<PodAskMessage> = {}): PodAskMessage {
  return {
    kind: 'ask',
    id: 'item-1',
    itemId: 'item-1',
    revision: 3,
    questions: [question()],
    state: 'pending',
    answered: {},
    at: null,
    ...extra
  }
}

function approval(extra: Partial<PodApprovalMessage> = {}): PodApprovalMessage {
  return {
    kind: 'approval',
    id: 'item-2',
    itemId: 'item-2',
    revision: 7,
    title: 'Run tests',
    toolName: 'Bash',
    detail: null,
    detailProse: false,
    options: [
      { ...option('allow_once'), intent: 'allow', recommended: true },
      { ...option('reject_once'), intent: 'deny' }
    ],
    declineTakesFeedback: true,
    state: 'pending',
    selectedOptionId: null,
    at: null,
    ...extra
  }
}

describe('podChoiceKey', () => {
  it('labels options A, B, C … Z, then AA', () => {
    expect([0, 1, 2, 25, 26, 27].map(podChoiceKey)).toEqual(['A', 'B', 'C', 'Z', 'AA', 'AB'])
  })
})

describe('podAnswerRequest for an ask card', () => {
  it('turns a one-tap pick into respondToQuestion answers with the compare-and-set revision', () => {
    const prompt = ask()
    expect(podAskAnswersOnTap(prompt)).toBe(true)
    expect(podAnswerRequest(prompt, podTapPick(prompt, 'b'))).toEqual({
      ok: true,
      request: {
        method: 'agentSession.respondToQuestion',
        fields: {
          itemId: 'item-1',
          expectedRevision: 3,
          answers: [{ questionId: 'q1', optionIds: ['b'] }]
        }
      }
    })
  })

  it('refuses an option the card did not offer', () => {
    expect(podAnswerRequest(ask(), { optionIds: { q1: ['zzz'] } })).toEqual({
      ok: false,
      reason: 'invalid-pick'
    })
  })

  it('refuses two picks on a single-select question', () => {
    expect(podAnswerRequest(ask(), { optionIds: { q1: ['a', 'b'] } }).ok).toBe(false)
  })

  it('sends several picks on a multi-select question, which no single tap answers', () => {
    const prompt = ask({ questions: [question({ multiSelect: true })] })
    expect(podAskAnswersOnTap(prompt)).toBe(false)
    const built = podAnswerRequest(prompt, { optionIds: { q1: ['a', 'c'] } })
    expect(built.ok && built.request.fields).toMatchObject({
      answers: [{ questionId: 'q1', optionIds: ['a', 'c'] }]
    })
  })

  it('sends a typed answer only where the question takes one', () => {
    const prompt = ask({ questions: [question({ allowsFreeText: true })] })
    const built = podAnswerRequest(prompt, { optionIds: {}, freeText: { q1: '別案で' } })
    expect(built.ok && built.request.fields).toMatchObject({
      answers: [{ questionId: 'q1', optionIds: [], other: '別案で' }]
    })
    expect(podAnswerRequest(ask(), { optionIds: {}, freeText: { q1: '別案で' } }).ok).toBe(false)
  })

  it.each([undefined, '', '  '])('sends an allowed blank answer (%j)', (text) => {
    const prompt = ask({
      questions: [question({ options: [], allowsFreeText: true, allowEmpty: true })]
    })
    const pick = { optionIds: {}, ...(text === undefined ? {} : { freeText: { q1: text } }) }
    expect(podUnansweredRequired(prompt, pick)).toBe(0)
    const built = podAnswerRequest(prompt, pick)
    expect(built.ok && built.request.fields).toMatchObject({
      answers: [{ questionId: 'q1', optionIds: [], other: text ?? '' }]
    })
    expect(podPromptAnsweredLocally(prompt, pick)).toMatchObject({
      answeredText: { q1: text ?? '' }
    })
  })

  it.each([{}, { allowEmpty: false }])('requires ordinary free text (%j)', (input) => {
    const prompt = ask({ questions: [question({ options: [], allowsFreeText: true, ...input })] })
    for (const text of ['', '  ']) {
      const pick = { optionIds: {}, freeText: { q1: text } }
      expect(podUnansweredRequired(prompt, pick)).toBe(1)
      expect(podAnswerRequest(prompt, pick)).toEqual({ ok: false, reason: 'invalid-pick' })
    }
  })

  it('leaves a skipped question empty without treating it as an answer', () => {
    const optional = question({ allowsFreeText: true, options: [], skippable: true })
    expect(podAnswerRequest(ask({ questions: [optional] }), { optionIds: {} }).ok).toBe(false)
    const prompt = ask({ questions: [optional, question({ id: 'q2' })] })
    const built = podAnswerRequest(prompt, { optionIds: { q2: ['a'] } })
    expect(built.ok && built.request.fields).toMatchObject({
      answers: [
        { questionId: 'q1', optionIds: [] },
        { questionId: 'q2', optionIds: ['a'] }
      ]
    })
  })

  it('keeps an empty Other field from taking the place of an offered choice', () => {
    const withChoices = question({ allowsFreeText: true, allowEmpty: true })
    const prompt = ask({ questions: [withChoices] })
    expect(podAnswerRequest(prompt, { optionIds: {}, freeText: { q1: '' } }).ok).toBe(false)
    const choice = podTapPick(prompt, 'a')
    const built = podAnswerRequest(prompt, { ...choice, freeText: { q1: '' } })
    expect(built.ok && built.request.fields).toMatchObject({
      answers: [{ questionId: 'q1', optionIds: ['a'] }]
    })
    const typed = podAnswerRequest(
      prompt,
      podEditAskDraft(prompt, choice, withChoices, { text: '  ' })
    )
    expect(typed.ok && typed.request.fields).toMatchObject({
      answers: [{ questionId: 'q1', optionIds: [], other: '  ' }]
    })
  })

  it('answers every question of a grouped card, one entry each', () => {
    const prompt = ask({ questions: [question(), question({ id: 'q2' })] })
    expect(podAnswerRequest(prompt, { optionIds: { q1: ['a'] } }).ok).toBe(false)
    expect(podAnswerRequest(prompt, { optionIds: { q1: ['a'], q2: ['c'] } }).ok).toBe(true)
  })

  it('will not answer a card that is already answered', () => {
    expect(podAnswerRequest(ask({ state: 'answered' }), podTapPick(ask(), 'a'))).toEqual({
      ok: false,
      reason: 'not-pending'
    })
  })
})

describe('podAnswerRequest for an approval card', () => {
  it('sends the one decision as respondToApproval', () => {
    expect(podAnswerRequest(approval(), podTapPick(approval(), 'allow_once'))).toEqual({
      ok: true,
      request: {
        method: 'agentSession.respondToApproval',
        fields: { itemId: 'item-2', expectedRevision: 7, optionId: 'allow_once' }
      }
    })
  })

  it('carries words only with a decline that takes them', () => {
    const decline = {
      optionIds: { [POD_APPROVAL_DECISION]: ['reject_once'] },
      feedback: '先にテスト'
    }
    const built = podAnswerRequest(approval(), decline)
    expect(built.ok && built.request.fields).toMatchObject({ feedback: '先にテスト' })
    const allow = { optionIds: { [POD_APPROVAL_DECISION]: ['allow_once'] }, feedback: '先にテスト' }
    const allowed = podAnswerRequest(approval(), allow)
    expect(allowed.ok && 'feedback' in allowed.request.fields).toBe(false)
    const silent = podAnswerRequest(approval({ declineTakesFeedback: false }), decline)
    expect(silent.ok && 'feedback' in silent.request.fields).toBe(false)
  })
})

describe('pending prompts', () => {
  it('counts only unanswered cards and marks a local answer at once', () => {
    const prompts = [ask(), approval(), ask({ id: 'done', state: 'answered' })]
    expect(podPendingPrompts(prompts)).toHaveLength(2)
    const answered = podPromptAnsweredLocally(ask(), podTapPick(ask(), 'a'))
    expect(answered).toMatchObject({ state: 'answered', answered: { q1: ['a'] } })
    expect(podPendingPrompts([answered])).toHaveLength(0)
  })

  it('keeps the typed words and the words of a decline on the card answered here', () => {
    const typing = ask({ questions: [question({ allowsFreeText: true })] })
    const typed = podPromptAnsweredLocally(typing, {
      optionIds: { q1: ['a'] },
      freeText: { q1: '  別案で  ', q2: '   ' }
    })
    expect(typed).toMatchObject({ answered: { q1: ['a'] }, answeredText: { q1: '別案で' } })
    expect('answeredText' in podPromptAnsweredLocally(ask(), podTapPick(ask(), 'a'))).toBe(false)

    const decline = {
      optionIds: { [POD_APPROVAL_DECISION]: ['reject_once'] },
      feedback: ' 先にテスト '
    }
    expect(podPromptAnsweredLocally(approval(), decline)).toMatchObject({
      state: 'answered',
      selectedOptionId: 'reject_once',
      feedback: '先にテスト'
    })
    // Words the host is never sent are not shown as sent.
    const allow = { optionIds: { [POD_APPROVAL_DECISION]: ['allow_once'] }, feedback: '先にテスト' }
    expect('feedback' in podPromptAnsweredLocally(approval(), allow)).toBe(false)
    const silent = approval({ declineTakesFeedback: false })
    expect('feedback' in podPromptAnsweredLocally(silent, decline)).toBe(false)
  })
})

it('switches a required single choice to text without clearing its sibling selections', () => {
  const single = question({ allowsFreeText: true })
  const multiple = question({ id: 'q2', multiSelect: true, allowsFreeText: true })
  const prompt = ask({ questions: [single, multiple] })
  const picked = podEditAskDraft(prompt, { optionIds: {} }, single, { optionId: 'a' })
  expect(podUnansweredRequired(prompt, picked)).toBe(1)
  expect(podAnswerRequest(prompt, picked).ok).toBe(false)

  const both = podEditAskDraft(prompt, picked, multiple, { optionId: 'b' })
  const withNote = podEditAskDraft(prompt, both, multiple, { text: 'also C' })
  const switched = podEditAskDraft(prompt, withNote, single, { text: 'another answer' })
  const built = podAnswerRequest(prompt, switched)
  expect(built.ok && built.request.fields).toMatchObject({
    answers: [
      { questionId: 'q1', optionIds: [], other: 'another answer' },
      { questionId: 'q2', optionIds: ['b'], other: 'also C' }
    ]
  })
  const back = podEditAskDraft(prompt, switched, single, { optionId: 'a' })
  expect(back.freeText).toEqual({ q1: '', q2: 'also C' })
  const cleared = podEditAskDraft(prompt, back, single, { optionId: 'a' })
  expect(podAnswerRequest(prompt, cleared).ok).toBe(false)
})
