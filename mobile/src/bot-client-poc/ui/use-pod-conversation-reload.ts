import { useEffect, useEffectEvent, useRef } from 'react'
import type { PodTranscript } from '../core/pod-chat-model'

export function usePodConversationReload(
  transcript: PodTranscript | null,
  scope: string,
  reload: () => void
): void {
  const reloadLists = useEffectEvent(reload)
  const previous = useRef<{ scope: string; hadActivity: boolean } | null>(null)
  const messages = transcript?.messages
  const pending =
    messages?.filter(
      (message) =>
        (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
    ).length ?? 0
  const lastId = messages?.[messages.length - 1]?.id
  const replying = transcript?.replying ?? false
  const hasTranscript = transcript !== null
  useEffect(() => {
    const hadActivity = previous.current?.scope === scope && previous.current.hadActivity
    const hasActivity = lastId !== undefined || replying
    previous.current = { scope, hadActivity: hasActivity }
    if (!hasTranscript || (!hasActivity && !hadActivity)) {
      return
    }
    const timer = setTimeout(() => reloadLists(), 400)
    return () => clearTimeout(timer)
  }, [scope, hasTranscript, pending, lastId, replying])
}
