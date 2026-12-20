import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { PodTranscript } from '../core/pod-chat-model'
import { POD_SPEECH_AUTOPLAY_START, podSpeechAutoplayStep } from '../speech/pod-speech-autoplay'
import { usePodSpeechSession } from './pod-speech-context'

const NO_SUBSCRIPTION = () => () => {}
const OFF = () => false

/**
 * Reading aloud in the chat on screen (`chatId`, null while none is): hands-free reads its new
 * replies, and leaving the chat (another chat, or back to the list) stops what is being read.
 * `transcriptRead` changes identity with each whole-chat snapshot from the host.
 */
export function usePodSpeechChat(
  chatId: string | null,
  reads: { transcript: PodTranscript | null; transcriptRead: unknown }
): void {
  const speech = usePodSpeechSession()
  const session = speech?.session
  const handsfree = useSyncExternalStore(
    session?.subscribe ?? NO_SUBSCRIPTION,
    session ? () => session.getState().handsfree : OFF,
    session ? () => session.getState().handsfree : OFF
  )
  const autoplay = useRef(POD_SPEECH_AUTOPLAY_START)
  const { transcript, transcriptRead: snapshot } = reads
  useEffect(() => {
    if (!session) {
      return
    }
    const step = podSpeechAutoplayStep(autoplay.current, {
      chatId,
      transcript,
      snapshot,
      enabled: handsfree
    })
    autoplay.current = step.state
    for (const reply of step.replies) {
      session.speak(reply.id, reply.text, 'auto')
    }
  }, [session, chatId, transcript, snapshot, handsfree])
  useEffect(() => () => session?.stop(), [session, chatId])
}

/** Stops what is being read, for the person typing (voice input included) or sending. */
export function usePodSpeechInterrupt(): () => void {
  const session = usePodSpeechSession()?.session
  return useCallback(() => {
    if (session?.getState().current) {
      session.stop()
    }
  }, [session])
}
