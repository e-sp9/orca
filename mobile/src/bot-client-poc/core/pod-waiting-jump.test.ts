import { describe, expect, it } from 'vitest'
import type { PodMessage } from './pod-chat-model'
import { podItemAskMessage } from './pod-item-ask'
import {
  POD_CARD_HEAD,
  podJumpOffset,
  podWaitingAbove,
  podWaitingIds,
  type PodRowBox
} from './pod-waiting-jump'

const shape = {
  body: '',
  decisions: [{ question: 'Go?', replies: [{ label: 'Yes', recommended: true }] }]
}
const item = (uid: string) =>
  podItemAskMessage(
    { uid, number: 1, title: uid, chat: { id: 'c1' } },
    { askId: 'e1', shape, open: [0], askedAt: 1 }
  )
const text = (id: string): PodMessage => ({
  kind: 'text',
  id,
  role: 'assistant',
  text: id,
  at: 1,
  streaming: false
})

describe('the 要確認 chip', () => {
  it('counts only cards still waiting', () => {
    const waiting = item('a')
    const answered = { ...item('b'), state: 'answered' as const }
    expect(podWaitingIds([text('t'), waiting, answered])).toEqual([waiting.id])
  })

  it('lists cards whose head scrolled above the header, nearest first', () => {
    const boxes = new Map<string, PodRowBox>([
      ['old', { top: 100, height: 300 }],
      ['older', { top: 20, height: 40 }],
      ['seen', { top: 900, height: 200 }],
      ['half', { top: 500, height: 200 }]
    ])
    // The header covers content above 555: old and older are out of sight, half shows its head.
    expect(podWaitingAbove(['older', 'old', 'seen', 'half'], boxes, 555)).toEqual(['old', 'older'])
    expect(podWaitingAbove(['older', 'old', 'seen', 'half'], boxes, 500 + POD_CARD_HEAD)).toEqual([
      'half',
      'old',
      'older'
    ])
  })

  it('leaves out cards not laid out yet, and nothing when all are in view', () => {
    expect(podWaitingAbove(['x'], new Map(), 1000)).toEqual([])
    expect(podWaitingAbove(['x'], new Map([['x', { top: 400, height: 100 }]]), 100)).toEqual([])
  })

  it('scrolls a card just under the header, never past the top', () => {
    expect(podJumpOffset({ top: 800, height: 120 }, 70)).toBe(718)
    expect(podJumpOffset({ top: 40, height: 120 }, 70)).toBe(0)
  })
})
