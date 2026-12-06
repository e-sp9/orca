// What the person does in a chat: each chat's composer (the draft being written and the message on
// its way, kept apart: see core/pod-outbox), sending, and answering a card (core/pod-answer-state).
// State lives in refs updated synchronously, so an answer that comes back late always applies to the
// latest draft and answers, never to a copy from the render that started the send.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodImageDraft,
  PodPromptMessage,
  PodPromptPick,
  PodWriteOutcome
} from '../core/pod-chat-model'
import {
  podAnswerInFlight,
  podAnswerSettled,
  podAnswerSubmitting,
  podReopenUnlanded,
  type PodHostCardRead,
  type PodLocalAnswers
} from '../core/pod-answer-state'
import {
  POD_EMPTY_COMPOSE,
  podComposeDiscard,
  podComposeEdit,
  podComposeFailed,
  podComposeRestore,
  podComposeSend,
  podComposeSent,
  type PodCompose,
  type PodDraft
} from '../core/pod-outbox'

const NOT_LANDED = '回答が届いていませんでした。もう一度回答できます'
const ANSWER_UNKNOWN = '回答の到達を確認中です（届いていなければ、もう一度回答できます）'

export function usePodChatActions(args: {
  facade: PodChatFacade
  chatId: string | null
  showToast: (message: string) => void
  pickImages: (() => Promise<PodImageDraft[]>) | undefined
  /** No picker on this platform: say so instead. */
  onNoPicker: () => void
  /** After a card's answer lands (or may have): counts and cards refresh. */
  onAnswered: () => void
  /** The host's latest reads of the open chat's cards: an answer in doubt they still list reopens. */
  transcriptRead: PodHostCardRead | null
  itemsRead: PodHostCardRead | null
}) {
  const { facade, chatId, showToast, transcriptRead, itemsRead } = args
  const composes = useRef<Readonly<Record<string, PodCompose>>>({})
  const answersRef = useRef<PodLocalAnswers>(new Map())
  const [, repaint] = useState(0)
  const [answers, setAnswers] = useState<PodLocalAnswers>(answersRef.current)

  const update = useCallback((target: string, change: (compose: PodCompose) => PodCompose) => {
    const before = composes.current[target] ?? POD_EMPTY_COMPOSE
    const after = change(before)
    if (after !== before) {
      composes.current = { ...composes.current, [target]: after }
      repaint((count) => count + 1)
    }
    return after
  }, [])

  const setLocalAnswers = useCallback((next: PodLocalAnswers) => {
    if (next !== answersRef.current) {
      answersRef.current = next
      setAnswers(next)
    }
  }, [])

  const compose = (chatId && composes.current[chatId]) || POD_EMPTY_COMPOSE
  const editDraft = (edit: (draft: PodDraft) => PodDraft) => {
    if (chatId) {
      update(chatId, (current) => podComposeEdit(current, edit))
    }
  }

  const send = async (from: 'draft' | 'failed' = 'draft') => {
    const target = chatId
    if (!target) {
      return
    }
    const started = podComposeSend(composes.current[target] ?? POD_EMPTY_COMPOSE, from)
    if (!started) {
      return
    }
    update(target, () => started.compose)
    const { payload } = started
    // Back in an empty composer, a toast says why; kept beside a newer draft, its bar says so.
    const fail = (message: string) => {
      const after = update(target, (current) => podComposeFailed(current, message))
      if (after.outbox?.status !== 'failed') {
        showToast(message)
      }
    }
    try {
      const imagePaths: string[] = []
      for (const image of payload.images) {
        imagePaths.push(await facade.uploadImage(target, image))
      }
      const outcome = await facade.send(target, { text: payload.text, imagePaths })
      if (outcome.status === 'rejected') {
        fail(outcome.message)
        return
      }
      update(target, podComposeSent)
      if (outcome.status === 'unknown') {
        showToast('送信結果を確認中です（再接続後に反映されます）')
      }
    } catch (failure) {
      fail(failure instanceof Error ? failure.message : '送信できませんでした')
    }
  }

  const answer = async (prompt: PodPromptMessage, pick: PodPromptPick) => {
    if (!chatId || podAnswerInFlight(answersRef.current, prompt.id)) {
      return
    }
    setLocalAnswers(podAnswerSubmitting(answersRef.current, prompt, pick))
    let outcome: PodWriteOutcome
    try {
      outcome = await facade.answer(chatId, prompt, pick)
    } catch {
      // No reply either way: it may have landed, so it is in doubt rather than refused.
      outcome = { status: 'unknown' }
    }
    setLocalAnswers(podAnswerSettled(answersRef.current, prompt.id, outcome, Date.now()))
    if (outcome.status === 'rejected') {
      showToast(outcome.message)
      return
    }
    if (outcome.status === 'unknown') {
      showToast(ANSWER_UNKNOWN)
    }
    args.onAnswered()
  }

  // A fresh host read (or an answer settling in doubt) checks whether an answer in doubt landed.
  useEffect(() => {
    let current = answersRef.current
    let reopened = 0
    for (const read of [transcriptRead, itemsRead]) {
      if (read) {
        const checked = podReopenUnlanded(current, read)
        current = checked.answers
        reopened += checked.reopened.length
      }
    }
    if (reopened > 0) {
      setLocalAnswers(current)
      showToast(NOT_LANDED)
    }
  }, [transcriptRead, itemsRead, answers, setLocalAnswers, showToast])

  const attach = async () => {
    if (!args.pickImages) {
      args.onNoPicker()
      return
    }
    const target = chatId
    try {
      const picked = await args.pickImages()
      if (target && picked.length > 0) {
        update(target, (current) =>
          podComposeEdit(current, (draft) => ({ ...draft, images: [...draft.images, ...picked] }))
        )
      }
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '画像を読み込めませんでした')
    }
  }

  return {
    draft: compose.draft,
    /** The failed message waiting beside a newer draft, if any. */
    failed: compose.outbox?.status === 'failed' ? compose.outbox : null,
    sending: compose.outbox?.status === 'sending',
    answers,
    send: () => send('draft'),
    retryFailed: () => send('failed'),
    restoreFailed: () => {
      if (chatId) {
        update(chatId, podComposeRestore)
      }
    },
    discardFailed: () => {
      if (chatId) {
        update(chatId, podComposeDiscard)
      }
    },
    answer,
    attach,
    setDraftText: (text: string) => editDraft((draft) => ({ ...draft, text })),
    removeImage: (id: string) =>
      editDraft((draft) => ({ ...draft, images: draft.images.filter((image) => image.id !== id) }))
  }
}
