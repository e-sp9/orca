import { describe, expect, it } from 'vitest'
import {
  nextPodSequence,
  podAnsweredHere,
  podAnswerBlocked,
  podAnswerSettled,
  podAnswerSubmitting,
  podReopenUnlanded,
  type PodLocalAnswers
} from './pod-answer-state'
import { podTapPick } from './pod-ask-answer'
import type { PodItemAskMessage } from './pod-chat-model'
import { podItemAskMessage } from './pod-item-ask'

const card: PodItemAskMessage = podItemAskMessage(
  { uid: 'i1', number: 1, title: 'Ship?', chat: { id: 'c1' } },
  {
    askId: 'e1',
    shape: {
      body: '',
      decisions: [{ question: 'Ship?', replies: [{ label: 'Yes', recommended: true }] }]
    },
    open: [0],
    askedAt: 10
  }
)
const pick = podTapPick(card, '0')
const empty: PodLocalAnswers = new Map()

describe('a card answered here', () => {
  it('stays pending while it is sent, and cannot be sent twice meanwhile', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(sending.get(card.id)).toMatchObject({ phase: 'submitting', settledSeq: null })
    expect(podAnsweredHere(sending).get(card.id)).toMatchObject({ state: 'pending' })
    expect(podAnswerBlocked(sending, card.id)).toBe(true)
  })

  it('is confirmed when the host takes it, editable with the reason when it refuses', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(
      podAnswerSettled(sending, card.id, { status: 'accepted' }, 5).get(card.id)
    ).toMatchObject({ phase: 'confirmed', settledSeq: 5 })
    const rejected = podAnswerSettled(
      sending,
      card.id,
      { status: 'rejected', message: 'changed' },
      5
    )
    expect(rejected.get(card.id)).toMatchObject({ phase: 'rejected', error: 'changed' })
    expect(podAnswerBlocked(rejected, card.id)).toBe(false)
    expect(
      podAnswerBlocked(podAnswerSettled(sending, card.id, { status: 'accepted' }, 5), card.id)
    ).toBe(true)
  })

  it('opens again when a read after an unknown delivery still lists it as waiting', () => {
    const older = nextPodSequence()
    const settled = nextPodSequence()
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      settled
    )
    expect(podAnswerBlocked(unknown, card.id)).toBe(true)
    for (const startedSeq of [older, settled]) {
      expect(podReopenUnlanded(unknown, { startedSeq, messages: [card] }).answers).toBe(unknown)
    }
    const fresh = podReopenUnlanded(unknown, { startedSeq: nextPodSequence(), messages: [card] })
    expect(fresh.reopened).toEqual([card.id])
    expect(fresh.answers.get(card.id)?.phase).toBe('rejected')
    expect(podAnsweredHere(fresh.answers).has(card.id)).toBe(false)
  })

  it('requires positive confirmation before showing a missing card as answered', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const landed = podReopenUnlanded(unknown, { startedSeq: 200, messages: [] })
    expect(landed.reopened).toEqual([])
    expect(landed.answers.get(card.id)?.phase).toBe('unknown')
    expect(podAnsweredHere(landed.answers).get(card.id)?.state).toBe('pending')
    const shownAnswered = podReopenUnlanded(unknown, {
      startedSeq: 200,
      messages: [{ ...card, state: 'answered' }]
    })
    expect(shownAnswered.reopened).toEqual([])
    expect(shownAnswered.answers.get(card.id)?.phase).toBe('confirmed')
  })

  it('ends a missing question without an answer and leaves its replacement answerable', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const replacement = podItemAskMessage(
      { uid: card.itemUid, number: 1, title: 'Ship?', chat: { id: 'c1' } },
      {
        askId: 'e2',
        shape: {
          body: '',
          decisions: [{ question: 'When?', replies: [{ label: 'Today', recommended: false }] }]
        },
        open: [0],
        askedAt: 20
      }
    )
    for (const messages of [[], [replacement]]) {
      const { answers, reopened } = podReopenUnlanded(unknown, {
        startedSeq: 200,
        messages,
        itemsChatId: 'c1'
      })
      expect(reopened).toEqual([])
      expect(podAnsweredHere(answers).get(card.id)).toMatchObject({
        state: 'ended-unknown',
        answered: {},
        answeredText: undefined
      })
      expect(podAnswerBlocked(answers, card.id)).toBe(true)
      expect(podAnswerBlocked(answers, replacement.id)).toBe(false)
    }
  })

  it('leaves an item in doubt when the read cannot speak for it', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    // Asked for before the answer settled, another chat's list, or a transcript (no waiting list).
    for (const read of [
      { startedSeq: 100, messages: [], itemsChatId: 'c1' },
      { startedSeq: 200, messages: [], itemsChatId: 'c2' },
      { startedSeq: 200, messages: [] }
    ]) {
      expect(podReopenUnlanded(unknown, read).answers).toBe(unknown)
    }
    // Still listed as waiting: it opens again rather than being confirmed.
    const still = podReopenUnlanded(unknown, {
      startedSeq: 200,
      messages: [card],
      itemsChatId: 'c1'
    })
    expect(still.reopened).toEqual([card.id])
    expect(still.answers.get(card.id)?.phase).toBe('rejected')
  })

  it('never takes a waiting list’s silence as an answer to a chat’s own question', () => {
    const question = {
      kind: 'ask' as const,
      id: 'q',
      itemId: 'q',
      revision: 1,
      questions: card.questions,
      state: 'pending' as const,
      answered: {},
      at: 5
    }
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, question, podTapPick(question, '0')),
      question.id,
      { status: 'unknown' },
      100
    )
    expect(
      podReopenUnlanded(unknown, { startedSeq: 200, messages: [], itemsChatId: 'c1' }).answers
    ).toBe(unknown)
  })

  it('says the answer never arrived when a question that had dropped off the list comes back', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const ended = podReopenUnlanded(unknown, {
      startedSeq: 200,
      messages: [],
      itemsChatId: 'c1'
    }).answers
    expect(ended.get(card.id)?.phase).toBe('ended-unknown')
    const back = podReopenUnlanded(ended, { startedSeq: 300, messages: [card], itemsChatId: 'c1' })
    expect(back.reopened).toEqual([card.id])
    expect(back.answers.get(card.id)).toMatchObject({
      phase: 'rejected',
      error: '回答が届いていませんでした。もう一度回答できます'
    })
    expect(podAnswerBlocked(back.answers, card.id)).toBe(false)
  })

  it('never reopens an answer still being sent or one the host confirmed', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(podReopenUnlanded(sending, { startedSeq: 1e12, messages: [card] }).reopened).toEqual([])
    const confirmed = podAnswerSettled(sending, card.id, { status: 'accepted' }, 100)
    expect(podReopenUnlanded(confirmed, { startedSeq: 200, messages: [card] }).reopened).toEqual([])
  })

  it('can be answered again after reopening, and settles like the first time', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const reopened = podReopenUnlanded(unknown, { startedSeq: 150, messages: [card] }).answers
    expect(podAnswerBlocked(reopened, card.id)).toBe(false)
    const again = podAnswerSubmitting(reopened, card, pick)
    expect(again.get(card.id)?.phase).toBe('submitting')
    expect(podAnswerSettled(again, card.id, { status: 'accepted' }, 300).get(card.id)?.phase).toBe(
      'confirmed'
    )
  })
})

it('reconciles uncertain sheet writes only on a fresh read covering the item', () => {
  const local = podAnswerSettled(
    podAnswerSubmitting(empty, card, pick),
    card.id,
    { status: 'unknown' },
    4
  )
  const read = { startedSeq: 5, messages: [] }
  expect(podReopenUnlanded(local, { ...read, itemsChatId: 'other' }).answers).toBe(local)
  expect(podReopenUnlanded(local, { ...read, allItems: true }).answers.get(card.id)?.phase).toBe(
    'ended-unknown'
  )
  expect(podReopenUnlanded(local, { ...read, messages: [card], allItems: true }).reopened).toEqual([
    card.id
  ])
})
