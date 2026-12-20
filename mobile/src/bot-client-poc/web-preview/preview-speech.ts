// Reading aloud in the web preview: the real speech worker and Web Audio. With `log`, the timings and
// every clip played stay on `window.podSpeechLog`, for the headless check that measures them and
// writes the audio out.
import { createPodSpeechWeb, type PodSpeechWebClip } from '../speech/pod-speech-web'
import type { PodSpeechMetric } from '../speech/pod-speech-session'
import { podSpeechSentences } from '../speech/pod-speech-sentences'
import { podSpeechText } from '../speech/pod-speech-text'

export function previewSpeech(log: boolean) {
  const metrics: (PodSpeechMetric & { at: number })[] = []
  const clips: PodSpeechWebClip[] = []
  const record = {
    metrics,
    clips,
    /** The sentences a reply is spoken in, as the session cuts them. */
    sentencesOf: (text: string) => podSpeechSentences(podSpeechText(text))
  }
  if (log) {
    Object.assign(window, { podSpeechLog: record })
  }
  return createPodSpeechWeb(
    log
      ? {
          onMetric: (metric) => record.metrics.push({ ...metric, at: performance.now() }),
          onClip: (clip) => record.clips.push(clip)
        }
      : {}
  )
}
