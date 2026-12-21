import type { PodChatAppProps } from '../ui/PodChatApp'
import { PodSpeechProvider } from '../ui/pod-speech-context'
import { PodHealthApp } from './PodHealthApp'
import { usePodSpeechEngine } from './use-pod-speech-engine'

/** Sabo's own additions around PodChat: Health Connect, and reading replies aloud. */
export function PodSaboApp(props: PodChatAppProps) {
  const { speech, host } = usePodSpeechEngine()
  return (
    <PodSpeechProvider value={speech}>
      <PodHealthApp {...props} />
      {host}
    </PodSpeechProvider>
  )
}
