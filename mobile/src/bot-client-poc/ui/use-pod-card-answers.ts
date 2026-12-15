import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodPromptMessage, PodPromptPick, PodWriteOutcome } from '../core/pod-chat-model'
import {
  nextPodSequence,
  podAnswerBlocked,
  podAnswerSettled,
  podAnswerSubmitting,
  podReopenUnlanded,
  type PodHostCardRead,
  type PodLocalAnswers
} from '../core/pod-answer-state'
const EMPTY_ANSWERS: PodLocalAnswers = new Map()

export function usePodCardAnswers(args: {
  facade: PodChatFacade
  scope: string
  chatId: string | null
  transcriptRead?: PodHostCardRead | null
  itemsRead: PodHostCardRead | null
  onAnswered: (prompt: PodPromptMessage, unknown: boolean) => void
  onRejected?: () => void
}) {
  const { facade, scope, chatId, transcriptRead, itemsRead } = args
  const answersRef = useRef(new Map<string, PodLocalAnswers>())
  const active = useRef<typeof args | null>(null)
  const [, repaint] = useState(0)
  const answers = answersRef.current.get(scope) ?? EMPTY_ANSWERS

  useLayoutEffect(() => {
    active.current = args
    return () => {
      active.current = null
    }
  }, [args])

  const setLocalAnswers = useCallback((target: string, next: PodLocalAnswers) => {
    if (next !== answersRef.current.get(target)) {
      answersRef.current.set(target, next)
      repaint((count) => count + 1)
    }
  }, [])

  const answer = async (prompt: PodPromptMessage, pick: PodPromptPick) => {
    const local = answersRef.current.get(scope) ?? EMPTY_ANSWERS
    const targetChat = prompt.kind === 'item-ask' ? (prompt.chatId ?? chatId) : chatId
    if (!targetChat || podAnswerBlocked(local, prompt.id)) {
      return
    }
    setLocalAnswers(scope, podAnswerSubmitting(local, prompt, pick))
    let outcome: PodWriteOutcome
    try {
      outcome = await facade.answer(targetChat, prompt, pick)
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
      current.onRejected?.()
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

  return { answer, answers }
}
