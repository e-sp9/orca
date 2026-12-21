import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore
} from 'react'
import type { PodTranscript } from '../core/pod-chat-model'
import type { PodTimelineEntry } from '../core/pod-timeline'
import { POD_SPEECH_AUTOPLAY_START, podSpeechAutoplayStep } from '../speech/pod-speech-autoplay'
import { podSpeechTurns, type PodSpeechTurn } from '../speech/pod-speech-turns'
import { usePodSpeechSession } from './pod-speech-context'

const NO_SUBSCRIPTION = () => () => {}
const OFF = () => false
const NO_TURNS: ReadonlyMap<string, PodSpeechTurn> = new Map()

/**
 * Reading aloud in the chat on screen (`chatId`, null while none is, or while the bot's profile
 * covers it): hands-free reads its new replies, and leaving the chat (another chat, the list, the
 * profile) stops what is being read and forgets a failure to retry there.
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
    session.setChat(chatId)
    return () => session.setChat(null)
  }, [session, chatId])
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
}

/** Stops what is being read, for the person typing (voice input included) or a send going out. */
export function usePodSpeechInterrupt(): () => void {
  const session = usePodSpeechSession()?.session
  return useCallback(() => {
    if (session?.getState().current) {
      session.stop()
    }
  }, [session])
}

/** The chat's finished bot turns a reply's speaker reads, by heading row; none without speech. */
export function usePodSpeechTurns(
  entries: readonly PodTimelineEntry[],
  replying: boolean,
  replyTurns: PodTranscript['replyTurns']
): ReadonlyMap<string, PodSpeechTurn> {
  const speaking = usePodSpeechSession() !== undefined
  const shown = useRef<ReadonlyMap<string, PodSpeechTurn>>(NO_TURNS)
  const turns = useMemo(
    () => (speaking ? podSpeechTurns(entries, { replying, replyTurns }, shown.current) : NO_TURNS),
    [speaking, entries, replying, replyTurns]
  )
  useLayoutEffect(() => {
    shown.current = turns
  })
  return turns
}
