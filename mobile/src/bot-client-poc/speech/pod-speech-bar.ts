// What the bar above the composer says about reading aloud, if anything. Pure, so its order is
// unit-tested: a reading under way comes first (with its stop), then a failure (with its retry),
// then the model downloading for hands-free.
import { speechJa } from '../locales/pod-speech-ja'
import type { PodSpeechState } from './pod-speech-session'

export type PodSpeechBarContent = { text: string; action: 'stop' | 'retry' | null; failed: boolean }

export function podSpeechBarContent(state: PodSpeechState): PodSpeechBarContent | null {
  const fetching =
    state.model === 'preparing'
      ? speechJa.fetching(state.progress === null ? null : Math.round(state.progress * 100))
      : null
  if (state.current) {
    const text = state.current.playing ? speechJa.speaking : (fetching ?? speechJa.waiting)
    return { text, action: 'stop', failed: false }
  }
  if (state.failure) {
    return { text: state.failure, action: 'retry', failed: true }
  }
  return state.handsfree && fetching ? { text: fetching, action: null, failed: false } : null
}
