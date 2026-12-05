// What the person does in a chat: the per-chat draft (words and screenshots), sending it, and
// answering a card. A card answered here reads as answered at once; a refusal puts it back.
import { useCallback, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodImageDraft, PodPromptMessage, PodPromptPick } from '../core/pod-chat-model'
import { podPromptAnsweredLocally } from '../core/pod-ask-answer'

type Draft = { text: string; images: PodImageDraft[] }
const EMPTY_DRAFT: Draft = { text: '', images: [] }

export function usePodChatActions(args: {
  facade: PodChatFacade
  chatId: string | null
  showToast: (message: string) => void
  pickImages: (() => Promise<PodImageDraft[]>) | undefined
  /** No picker on this platform: say so instead. */
  onNoPicker: () => void
  /** After a card's answer lands: counts and cards refresh. */
  onAnswered: () => void
}) {
  const { facade, chatId, showToast } = args
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [sending, setSending] = useState(false)
  const [answered, setAnswered] = useState<ReadonlyMap<string, PodPromptMessage>>(new Map())

  const draft = (chatId && drafts[chatId]) || EMPTY_DRAFT
  const setDraft = useCallback(
    (next: (previous: Draft) => Draft) => {
      if (chatId) {
        setDrafts((previous) => ({ ...previous, [chatId]: next(previous[chatId] ?? EMPTY_DRAFT) }))
      }
    },
    [chatId]
  )

  const send = async () => {
    if (!chatId || sending) {
      return
    }
    const sent = draft
    setSending(true)
    setDraft(() => EMPTY_DRAFT)
    try {
      const imagePaths: string[] = []
      for (const image of sent.images) {
        imagePaths.push(await facade.uploadImage(chatId, image))
      }
      const outcome = await facade.send(chatId, { text: sent.text, imagePaths })
      if (outcome.status === 'rejected') {
        setDraft(() => sent)
        showToast(outcome.message)
      } else if (outcome.status === 'unknown') {
        showToast('送信結果を確認中です（再接続後に反映されます）')
      }
    } catch (failure) {
      setDraft(() => sent)
      showToast(failure instanceof Error ? failure.message : '送信できませんでした')
    } finally {
      setSending(false)
    }
  }

  const answer = async (prompt: PodPromptMessage, pick: PodPromptPick) => {
    if (!chatId) {
      return
    }
    setAnswered((previous) =>
      new Map(previous).set(prompt.id, podPromptAnsweredLocally(prompt, pick))
    )
    const outcome = await facade.answer(chatId, prompt, pick)
    if (outcome.status === 'rejected') {
      setAnswered((previous) => {
        const next = new Map(previous)
        next.delete(prompt.id)
        return next
      })
      showToast(outcome.message)
      return
    }
    if (outcome.status === 'unknown') {
      showToast('回答の到達を確認中です（再接続後に反映されます）')
    }
    args.onAnswered()
  }

  const attach = async () => {
    if (!args.pickImages) {
      args.onNoPicker()
      return
    }
    try {
      const picked = await args.pickImages()
      if (picked.length > 0) {
        setDraft((previous) => ({ ...previous, images: [...previous.images, ...picked] }))
      }
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '画像を読み込めませんでした')
    }
  }

  return {
    draft,
    sending,
    answered,
    send,
    answer,
    attach,
    setDraftText: (text: string) => setDraft((previous) => ({ ...previous, text })),
    removeImage: (id: string) =>
      setDraft((previous) => ({
        ...previous,
        images: previous.images.filter((image) => image.id !== id)
      }))
  }
}
