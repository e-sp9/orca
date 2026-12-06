import { describe, expect, it } from 'vitest'
import {
  podAnsweredHere,
  podAnswerInFlight,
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
  it('reads as answered while it is sent, and cannot be sent twice meanwhile', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(sending.get(card.id)).toMatchObject({ phase: 'submitting', settledAt: null })
    expect(podAnsweredHere(sending).get(card.id)).toMatchObject({ state: 'answered' })
    expect(podAnswerInFlight(sending, card.id)).toBe(true)
  })

  it('is confirmed when the host takes it, dropped when it refuses', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(
      podAnswerSettled(sending, card.id, { status: 'accepted' }, 5).get(card.id)
    ).toMatchObject({ phase: 'confirmed', settledAt: 5 })
    expect(
      podAnswerSettled(sending, card.id, { status: 'rejected', message: 'changed' }, 5).has(card.id)
    ).toBe(false)
    expect(
      podAnswerInFlight(podAnswerSettled(sending, card.id, { status: 'accepted' }, 5), card.id)
    ).toBe(false)
  })

  it('opens again when a read after an unknown delivery still lists it as waiting', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    expect(unknown.get(card.id)).toMatchObject({ phase: 'unknown', settledAt: 100 })
    // A read asked for before the answer settled proves nothing.
    const early = podReopenUnlanded(unknown, { startedAt: 99, messages: [card] })
    expect(early.reopened).toEqual([])
    expect(early.answers).toBe(unknown)
    // A later read still waiting on the same ask: it never landed, so it can be answered again.
    const fresh = podReopenUnlanded(unknown, { startedAt: 100, messages: [card] })
    expect(fresh.reopened).toEqual([card.id])
    expect(fresh.answers.has(card.id)).toBe(false)
    expect(podAnsweredHere(fresh.answers).has(card.id)).toBe(false)
  })

  it('stays answered when the later read no longer lists it (it landed)', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const landed = podReopenUnlanded(unknown, { startedAt: 200, messages: [] })
    expect(landed.reopened).toEqual([])
    expect(landed.answers.get(card.id)?.phase).toBe('unknown')
    const shownAnswered = podReopenUnlanded(unknown, {
      startedAt: 200,
      messages: [{ ...card, state: 'answered' }]
    })
    expect(shownAnswered.reopened).toEqual([])
  })

  it('never reopens an answer still being sent or one the host confirmed', () => {
    const sending = podAnswerSubmitting(empty, card, pick)
    expect(podReopenUnlanded(sending, { startedAt: 1e12, messages: [card] }).reopened).toEqual([])
    const confirmed = podAnswerSettled(sending, card.id, { status: 'accepted' }, 100)
    expect(podReopenUnlanded(confirmed, { startedAt: 200, messages: [card] }).reopened).toEqual([])
  })

  it('can be answered again after reopening, and settles like the first time', () => {
    const unknown = podAnswerSettled(
      podAnswerSubmitting(empty, card, pick),
      card.id,
      { status: 'unknown' },
      100
    )
    const reopened = podReopenUnlanded(unknown, { startedAt: 150, messages: [card] }).answers
    expect(podAnswerInFlight(reopened, card.id)).toBe(false)
    const again = podAnswerSubmitting(reopened, card, pick)
    expect(again.get(card.id)?.phase).toBe('submitting')
    expect(podAnswerSettled(again, card.id, { status: 'accepted' }, 300).get(card.id)?.phase).toBe(
      'confirmed'
    )
  })
})
