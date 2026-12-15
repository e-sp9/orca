import { PodChatApp, type PodChatAppProps } from '../ui/PodChatApp'
import { PodHealthProvider } from '../ui/pod-health-context'
import { usePodHealthConnect } from './pod-health-connect'

export function PodHealthApp(props: PodChatAppProps) {
  const bridge = usePodHealthConnect()
  return (
    <PodHealthProvider value={bridge}>
      <PodChatApp {...props} />
    </PodHealthProvider>
  )
}
