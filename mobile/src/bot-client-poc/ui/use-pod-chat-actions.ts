// What the person does in a chat: each chat's composer (the draft being written and the message on
// its way, kept apart: see core/pod-outbox), sending, and answering a card (core/pod-answer-state).
// State lives in refs updated synchronously, so an answer that comes back late always applies to the
// latest draft and answers, never to a copy from the render that started the send.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodPickedImages,
  PodPromptMessage,
  PodPromptPick,
  PodWriteOutcome
} from '../core/pod-chat-model'
import {
  nextPodSequence,
  podAnswerBlocked,
  podAnswerSettled,
  podAnswerSubmitting,
  podReopenUnlanded,
  type PodHostCardRead,
  type PodLocalAnswers
} from '../core/pod-answer-state'
import {
  POD_IMAGE_MAX_COUNT,
  PodImageCountError,
  podImageFailureText,
  podImageUploadFailureText
} from '../core/pod-image-fit'
import {
  POD_EMPTY_COMPOSE,
  podComposeDiscard,
  podComposeEdit,
  podComposeFailed,
  podComposeRestore,
  podComposeSend,
  podComposeSent,
  podComposeUnknown,
  type PodCompose,
  type PodDraft
} from '../core/pod-outbox'

const EMPTY_ANSWERS: PodLocalAnswers = new Map()

export function usePodChatActions(args: {
  facade: PodChatFacade
  chatId: string | null
  scope: string
  showToast: (message: string) => void
  pickImages: ((room: number) => Promise<PodPickedImages>) | undefined
  /** No picker on this platform: say so instead. */
  onNoPicker: () => void
  /** After a card's answer lands (or may have): counts and cards refresh. */
  onAnswered: (prompt: PodPromptMessage, unknown: boolean) => void
  /** The host's latest reads of the open chat's cards: an answer in doubt they still list reopens. */
  transcriptRead: PodHostCardRead | null
  itemsRead: PodHostCardRead | null
}) {
  const { facade, chatId, scope, showToast, transcriptRead, itemsRead } = args
  const composes = useRef<Readonly<Record<string, PodCompose>>>({})
  const answersRef = useRef(new Map<string, PodLocalAnswers>())
  const active = useRef<typeof args | null>(null)
  /** The chats a visit to the photo picker is still reading pictures for. */
  const attaching = useRef(new Set<string>())
  const [, repaint] = useState(0)
  const answers = answersRef.current.get(scope) ?? EMPTY_ANSWERS

  useLayoutEffect(() => {
    active.current = args
    return () => {
      active.current = null
    }
  }, [args])

  const update = useCallback((target: string, change: (compose: PodCompose) => PodCompose) => {
    const before = composes.current[target] ?? POD_EMPTY_COMPOSE
    const after = change(before)
    if (after !== before) {
      composes.current = { ...composes.current, [target]: after }
      repaint((count) => count + 1)
    }
    return after
  }, [])

  const setLocalAnswers = useCallback((target: string, next: PodLocalAnswers) => {
    if (next !== answersRef.current.get(target)) {
      answersRef.current.set(target, next)
      repaint((count) => count + 1)
    }
  }, [])

  const compose = composes.current[scope] ?? POD_EMPTY_COMPOSE
  const editDraft = (edit: (draft: PodDraft) => PodDraft) => {
    if (chatId) {
      update(scope, (current) => podComposeEdit(current, edit))
    }
  }

  const send = async (from: 'draft' | 'failed' = 'draft') => {
    if (!chatId) {
      return
    }
    const started = podComposeSend(composes.current[scope] ?? POD_EMPTY_COMPOSE, from)
    if (!started) {
      return
    }
    update(scope, () => started.compose)
    const { payload } = started
    // Back in an empty composer, a toast says why; kept beside a newer draft, its bar says so.
    const fail = (message: string) => {
      const after = update(scope, (current) => podComposeFailed(current, message))
      if (after.outbox?.status !== 'failed') {
        showToast(message)
      }
    }
    const imagePaths: string[] = []
    try {
      for (const image of payload.images) {
        imagePaths.push(await facade.uploadImage(chatId, image))
      }
    } catch (failure) {
      fail(podImageUploadFailureText(failure))
      return
    }

    let outcome: PodWriteOutcome
    try {
      outcome = await facade.send(chatId, { text: payload.text, imagePaths })
    } catch {
      outcome = { status: 'unknown' }
    }
    if (outcome.status === 'rejected') {
      fail(outcome.message)
    } else {
      update(scope, outcome.status === 'unknown' ? podComposeUnknown : podComposeSent)
    }
  }

  const answer = async (prompt: PodPromptMessage, pick: PodPromptPick) => {
    const local = answersRef.current.get(scope) ?? EMPTY_ANSWERS
    if (!chatId || podAnswerBlocked(local, prompt.id)) {
      return
    }
    setLocalAnswers(scope, podAnswerSubmitting(local, prompt, pick))
    let outcome: PodWriteOutcome
    try {
      outcome = await facade.answer(chatId, prompt, pick)
    } catch {
      outcome = { status: 'unknown' }
    }
    const latest = answersRef.current.get(scope) ?? EMPTY_ANSWERS
    setLocalAnswers(scope, podAnswerSettled(latest, prompt.id, outcome, nextPodSequence()))
    const current = active.current
    if (current?.scope !== scope || current.facade !== facade) {
      return
    }
    if (outcome.status === 'rejected') {
      return
    }
    current.onAnswered(prompt, outcome.status === 'unknown')
  }

  useEffect(() => {
    const local = answersRef.current.get(scope)
    if (!local) {
      return
    }
    let current = local
    for (const read of [transcriptRead, itemsRead]) {
      if (read) {
        const checked = podReopenUnlanded(current, read)
        current = checked.answers
      }
    }
    if (current !== local) {
      setLocalAnswers(scope, current)
    }
  }, [scope, transcriptRead, itemsRead, answers, setLocalAnswers])

  const attach = async () => {
    if (!args.pickImages) {
      args.onNoPicker()
      return
    }
    if (!chatId || attaching.current.has(scope)) {
      return
    }
    const room = () =>
      POD_IMAGE_MAX_COUNT - (composes.current[scope] ?? POD_EMPTY_COMPOSE).draft.images.length
    if (room() < 1) {
      showToast(podImageFailureText(new PodImageCountError()))
      return
    }
    attaching.current.add(scope)
    repaint((count) => count + 1)
    try {
      const picked = await args.pickImages(room())
      // The draft may have filled while the pictures were read: only what still fits is added.
      const fitting = picked.images.slice(0, Math.max(0, room()))
      if (fitting.length > 0) {
        update(scope, (current) =>
          podComposeEdit(current, (draft) => ({ ...draft, images: [...draft.images, ...fitting] }))
        )
      }
      const failure =
        picked.failure ??
        (fitting.length < picked.images.length
          ? podImageFailureText(new PodImageCountError())
          : null)
      if (failure) {
        showToast(failure)
      }
    } catch (failure) {
      showToast(podImageFailureText(failure))
    } finally {
      attaching.current.delete(scope)
      repaint((count) => count + 1)
    }
  }

  return {
    draft: compose.draft,
    /** The failed message waiting beside a newer draft, if any. */
    failed: compose.outbox?.status === 'sending' ? null : compose.outbox,
    sending: compose.outbox?.status === 'sending',
    /** Pictures are being read for this chat's draft. */
    attaching: attaching.current.has(scope),
    answers,
    send: () => send('draft'),
    retryFailed: () => send('failed'),
    restoreFailed: () => {
      if (chatId) {
        update(scope, podComposeRestore)
      }
    },
    discardFailed: () => {
      if (chatId) {
        update(scope, podComposeDiscard)
      }
    },
    answer,
    attach,
    setDraftText: (text: string) => editDraft((draft) => ({ ...draft, text })),
    removeImage: (id: string) =>
      editDraft((draft) => ({ ...draft, images: draft.images.filter((image) => image.id !== id) }))
  }
}
