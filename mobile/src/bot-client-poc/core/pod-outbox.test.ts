import { describe, expect, it } from 'vitest'
import type { PodImageDraft } from './pod-chat-model'
import {
  POD_EMPTY_COMPOSE,
  createPodOutbox,
  podComposeDiscard,
  podComposeEdit,
  podComposeFailed,
  podComposeRestore,
  podComposeSend,
  podComposeSent,
  podComposeUnknown,
  type PodCompose
} from './pod-outbox'

const shot = (id: string): PodImageDraft => ({
  id,
  name: `${id}.png`,
  base64: 'AA',
  previewUri: null
})
const typed = (text: string, images: PodImageDraft[] = []): PodCompose =>
  podComposeEdit(POD_EMPTY_COMPOSE, () => ({ text, images }))

function sendFrom(compose: PodCompose, from: 'draft' | 'failed' = 'draft') {
  const started = podComposeSend(compose, from)
  if (!started) {
    throw new Error('nothing was sent')
  }
  return started
}

describe('a chat composer while a message is sent', () => {
  it('clears for the next message and clears the outbox once sent', () => {
    const { compose, payload } = sendFrom(typed('hello', [shot('a')]))
    expect(payload).toEqual({ text: 'hello', images: [shot('a')] })
    expect(compose).toEqual({
      draft: { text: '', images: [] },
      outbox: { status: 'sending', payload }
    })
    expect(podComposeSent(compose)).toEqual({ draft: { text: '', images: [] }, outbox: null })
  })

  it('sends nothing empty, and nothing more while a message is on its way', () => {
    expect(podComposeSend(typed('   '), 'draft')).toBeNull()
    expect(podComposeSend(POD_EMPTY_COMPOSE, 'failed')).toBeNull()
    const { compose } = sendFrom(typed('one'))
    expect(
      podComposeSend(
        podComposeEdit(compose, () => ({ text: 'two', images: [] })),
        'draft'
      )
    ).toBeNull()
  })

  it('puts a failed message back when nothing new was written', () => {
    const { compose } = sendFrom(typed('hello', [shot('a')]))
    expect(podComposeFailed(compose, 'offline')).toEqual({
      draft: { text: 'hello', images: [shot('a')] },
      outbox: null
    })
  })

  it('keeps the next message typed (and pictured) during the send when the send fails', () => {
    const { compose } = sendFrom(typed('first'))
    const writing = podComposeEdit(compose, () => ({ text: 'second', images: [shot('b')] }))
    const failed = podComposeFailed(writing, 'offline')
    // The new draft is untouched; the failed message waits beside it.
    expect(failed.draft).toEqual({ text: 'second', images: [shot('b')] })
    expect(failed.outbox).toEqual({
      status: 'failed',
      payload: { text: 'first', images: [] },
      message: 'offline'
    })
  })

  it('sends the failed message again without touching the new draft', () => {
    const { compose } = sendFrom(typed('first'))
    const failed = podComposeFailed(
      podComposeEdit(compose, () => ({ text: 'second', images: [] })),
      'offline'
    )
    const retry = sendFrom(failed, 'failed')
    expect(retry.payload).toEqual({ text: 'first', images: [] })
    expect(retry.compose.draft.text).toBe('second')
    expect(podComposeSent(retry.compose)).toEqual({
      draft: { text: 'second', images: [] },
      outbox: null
    })
  })

  it('puts the failed message back ahead of the new draft, or drops it, on request', () => {
    const { compose } = sendFrom(typed('first', [shot('a')]))
    const failed = podComposeFailed(
      podComposeEdit(compose, () => ({ text: 'second', images: [shot('b')] })),
      'offline'
    )
    expect(podComposeRestore(failed)).toEqual({
      draft: { text: 'first\nsecond', images: [shot('a'), shot('b')] },
      outbox: null
    })
    expect(podComposeDiscard(failed)).toEqual({
      draft: { text: 'second', images: [shot('b')] },
      outbox: null
    })
  })

  it.each([
    ['説明です。\n\n', '```\ncode\n```', '説明です。\n\n```\ncode\n```'],
    ['一行目  ', '二行目', '一行目  \n二行目'],
    ['一行目\n', '二行目', '一行目\n二行目'],
    ['一行目', '\n二行目', '一行目\n二行目'],
    ['一行目\n\n', '   ', '一行目\n\n   '],
    ['  \n', '二行目', '  \n二行目']
  ])('keeps the failed text %j as written when it goes back before %j', (first, later, text) => {
    const { compose } = sendFrom(typed(first, [shot('a')]))
    const failed = podComposeFailed(
      podComposeEdit(compose, () => ({ text: later, images: [shot('b')] })),
      'offline'
    )
    expect(podComposeRestore(failed).draft.text).toBe(text)
  })

  it('moves a failed message into the composer when a newer draft is sent past it', () => {
    const { compose } = sendFrom(typed('first'))
    const failed = podComposeFailed(
      podComposeEdit(compose, () => ({ text: 'second', images: [] })),
      'offline'
    )
    const next = sendFrom(failed)
    expect(next.payload.text).toBe('second')
    expect(next.compose.draft).toEqual({ text: 'first', images: [] })
  })

  it('retains an unconfirmed message and its attachments beside a newer draft', () => {
    const { compose } = sendFrom(typed('first', [shot('a')]))
    const unknown = podComposeUnknown(compose)
    expect(unknown.outbox).toMatchObject({
      status: 'unknown',
      payload: { text: 'first', images: [shot('a')] }
    })
    const newer = { text: 'second', images: [shot('b')] }
    const writing = podComposeEdit(unknown, () => newer)
    expect(podComposeSend(writing, 'draft')).toBeNull()
    expect(sendFrom(writing, 'failed').payload).toEqual({ text: 'first', images: [shot('a')] })
    expect(sendFrom(writing, 'failed').compose.draft).toEqual(newer)
    expect(podComposeRestore(writing)).toEqual({
      draft: { text: 'first\nsecond', images: [shot('a'), shot('b')] },
      outbox: null
    })
    expect(podComposeDiscard(writing)).toEqual({ draft: newer, outbox: null })
  })

  it('ignores a late result for a message no longer on its way', () => {
    expect(podComposeFailed(typed('x'), 'offline')).toEqual(typed('x'))
    expect(podComposeSent(typed('x'))).toEqual(typed('x'))
  })
})

it('keeps the two drafts when combining would exceed the count or byte budget', () => {
  const large = 'A'.repeat(5 * 1024 * 1024)
  const make = (count: number, base64: string) =>
    Array.from({ length: count }, (_, index) => ({ ...shot(String(index)), base64 }))
  for (const images of [make(11, 'AAAA'), make(9, large)]) {
    const { compose } = sendFrom(typed('first', images))
    const writing = podComposeEdit(compose, () => ({ text: 'second', images }))
    const failed = podComposeFailed(writing, 'offline')
    expect(podComposeRestore(failed)).toBe(failed)
    expect(podComposeSend(failed, 'failed')?.payload.images).toEqual(images)
    expect(podComposeSend(failed, 'draft')?.payload.images).toEqual(images)
    expect(podComposeSend(typed('too many', [...images, ...images]), 'draft')).toBeNull()
  }
})

it('keeps edits and a late send failure in the original chat after a switch', () => {
  const chat = createPodOutbox()
  const original = chat('a')
  original.update(() => sendFrom(typed('first')).compose)
  original.update((current) => podComposeEdit(current, (draft) => ({ ...draft, text: 'later' })))
  const other = chat('b')
  other.update(() => typed('other thread'))
  original.update((current) => podComposeFailed(current, 'offline'))
  expect(chat('a').read().outbox?.payload.text).toBe('first')
  expect(chat('a').update(podComposeRestore).draft.text).toBe('first\nlater')
  expect(other.read().draft.text).toBe('other thread')
})
