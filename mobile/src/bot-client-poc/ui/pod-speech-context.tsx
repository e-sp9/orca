import { createContext, useContext, useSyncExternalStore } from 'react'
import type { PodSpeechSession, PodSpeechState } from '../speech/pod-speech-session'

/** Reading aloud, where the platform has it: the session, and what must run inside a tap (a
 *  browser's AudioContext starts only from one). Absent elsewhere, and the controls hide. */
export type PodSpeechValue = { session: PodSpeechSession; unlock?: () => void }

const SpeechContext = createContext<PodSpeechValue | undefined>(undefined)
export const PodSpeechProvider = SpeechContext.Provider

const SILENT: PodSpeechState = {
  handsfree: false,
  model: 'cold',
  progress: null,
  current: null,
  failure: null
}
const NO_SUBSCRIPTION = () => () => {}
const SILENT_STATE = () => SILENT

/** The session alone, for code that acts on it without drawing its state. */
export function usePodSpeechSession(): PodSpeechValue | undefined {
  return useContext(SpeechContext)
}

/** The session and its state, redrawn as it changes; null where reading aloud is unavailable. */
export function usePodSpeech(): (PodSpeechValue & { state: PodSpeechState }) | null {
  const value = useContext(SpeechContext)
  const state = useSyncExternalStore(
    value?.session.subscribe ?? NO_SUBSCRIPTION,
    value?.session.getState ?? SILENT_STATE,
    value?.session.getState ?? SILENT_STATE
  )
  return value ? { ...value, state } : null
}
