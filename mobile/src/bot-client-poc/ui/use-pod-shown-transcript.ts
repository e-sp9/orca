import { useMemo } from 'react'
import { podAnsweredHere, type PodLocalAnswers } from '../core/pod-answer-state'
import type { PodItemAskMessage, PodTranscript } from '../core/pod-chat-model'
import { podShownMessages } from '../core/pod-shown-messages'

/** The transcript, then the chat's waiting items; cards answered here read as answered. */
export function usePodShownTranscript(
  reads: { transcript: PodTranscript | null; itemAsks: readonly PodItemAskMessage[] },
  answers: PodLocalAnswers,
  itemsChatId: string | null
): PodTranscript | null {
  const answeredHere = useMemo(() => podAnsweredHere(answers), [answers])
  const { transcript, itemAsks } = reads
  return useMemo(
    () =>
      transcript && {
        ...transcript,
        messages: podShownMessages(transcript.messages, itemAsks, answeredHere, itemsChatId)
      },
    [transcript, itemAsks, answeredHere, itemsChatId]
  )
}
