// Each chat's composer keeps two things apart: the draft being written, and the message on its way
// (the outbox). Sending moves the draft into the outbox and clears the composer, so the next message
// can be written while the first is sent. A failed send never overwrites that next message: into an
// empty composer it comes back as the draft; over a draft already started it waits beside it as a
// failed message, to send again, put back into the draft (joined, nothing lost) or drop.
import type { PodImageDraft } from './pod-chat-model'

export type PodDraft = { text: string; images: PodImageDraft[] }

export type PodOutbox =
  | { status: 'sending'; payload: PodDraft }
  | { status: 'failed' | 'unknown'; payload: PodDraft; message: string }

export type PodCompose = { draft: PodDraft; outbox: PodOutbox | null }

export const POD_EMPTY_DRAFT: PodDraft = { text: '', images: [] }
export const POD_EMPTY_COMPOSE: PodCompose = { draft: POD_EMPTY_DRAFT, outbox: null }

export function podDraftEmpty(draft: PodDraft): boolean {
  return draft.text.trim().length === 0 && draft.images.length === 0
}

/**
 * Starts sending the draft (`from: 'draft'`) or the failed message again (`from: 'failed'`).
 * Null when there is nothing to send or a message is already on its way.
 */
export function podComposeSend(
  compose: PodCompose,
  from: 'draft' | 'failed'
): { compose: PodCompose; payload: PodDraft } | null {
  if (compose.outbox?.status === 'sending') {
    return null
  }
  if (from === 'failed') {
    if (!compose.outbox) {
      return null
    }
    const payload = compose.outbox.payload
    return { compose: { ...compose, outbox: { status: 'sending', payload } }, payload }
  }
  if (compose.outbox?.status === 'unknown' || podDraftEmpty(compose.draft)) {
    return null
  }
  // A new draft sent while an earlier message waits as failed: the failed one moves into the emptied
  // composer, so it is still there to send or edit.
  const payload = compose.draft
  const kept = compose.outbox?.status === 'failed' ? compose.outbox.payload : null
  return {
    compose: {
      draft: kept ?? POD_EMPTY_DRAFT,
      outbox: { status: 'sending', payload }
    },
    payload
  }
}

/** The host took the message. */
export function podComposeSent(compose: PodCompose): PodCompose {
  return compose.outbox?.status === 'sending' ? { ...compose, outbox: null } : compose
}

/**
 * The send failed. Into an empty composer the message comes back as the draft; over a draft the
 * person already started, it waits as a failed message instead, so neither is lost.
 */
export function podComposeFailed(compose: PodCompose, message: string): PodCompose {
  if (compose.outbox?.status !== 'sending') {
    return compose
  }
  const payload = compose.outbox.payload
  if (podDraftEmpty(compose.draft)) {
    return { draft: payload, outbox: null }
  }
  return { ...compose, outbox: { status: 'failed', payload, message } }
}

export function podComposeUnknown(compose: PodCompose): PodCompose {
  if (compose.outbox?.status !== 'sending') {
    return compose
  }
  return {
    ...compose,
    outbox: {
      status: 'unknown',
      payload: compose.outbox.payload,
      message: '届いたか確認できませんでした。再送すると重複することがあります'
    }
  }
}

/** Puts the retained message back into the composer ahead of what was written since. */
export function podComposeRestore(compose: PodCompose): PodCompose {
  if (!compose.outbox || compose.outbox.status === 'sending') {
    return compose
  }
  const failed = compose.outbox.payload
  const text = [failed.text.trimEnd(), compose.draft.text]
    .filter((part) => part.trim().length > 0)
    .join('\n')
  return { draft: { text, images: [...failed.images, ...compose.draft.images] }, outbox: null }
}

export function podComposeDiscard(compose: PodCompose): PodCompose {
  return compose.outbox && compose.outbox.status !== 'sending'
    ? { ...compose, outbox: null }
    : compose
}

export function podComposeEdit(
  compose: PodCompose,
  edit: (draft: PodDraft) => PodDraft
): PodCompose {
  return { ...compose, draft: edit(compose.draft) }
}
