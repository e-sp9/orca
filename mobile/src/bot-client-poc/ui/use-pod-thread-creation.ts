import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'

export function usePodThreadCreation({
  facade,
  targetId: defaultTargetId,
  selectedBotId,
  screen,
  reloadThreads,
  showToast,
  onCreated
}: {
  facade: PodChatFacade
  targetId: string | null
  selectedBotId: string | null
  screen: string
  reloadThreads: () => void
  showToast: (message: string) => void
  onCreated: (botId: string, chatId: string) => void
}) {
  const inFlight = useRef(false)
  const [creatingThread, setCreatingThread] = useState(false)
  const visit = useMemo(() => ({ screen }), [screen])
  const latest = useRef({ facade, visit, selectedBotId, reloadThreads })
  useLayoutEffect(() => {
    latest.current = { facade, visit, selectedBotId, reloadThreads }
  }, [facade, visit, selectedBotId, reloadThreads])

  /** Starts a chat with `botId`, or with the open (else the default) bot when none is given. */
  const newThread = async (botId?: string) => {
    const targetId = botId ?? defaultTargetId
    if (inFlight.current) {
      return
    }
    if (!targetId) {
      showToast('Bot を選んでください')
      return
    }
    inFlight.current = true
    setCreatingThread(true)
    const stillHere = () => latest.current.facade === facade && latest.current.visit === visit
    try {
      const created = await facade.startThread(targetId)
      if (latest.current.facade === facade && latest.current.selectedBotId === targetId) {
        latest.current.reloadThreads()
      }
      if (stillHere()) {
        onCreated(targetId, created)
      }
    } catch (failure) {
      // A failure is said even when the screen changed while waiting (a search opened): only
      // another host's screen has nothing to do with it.
      if (latest.current.facade === facade) {
        showToast(failure instanceof Error ? failure.message : '新しいチャットを作れませんでした')
      }
    } finally {
      inFlight.current = false
      setCreatingThread(false)
    }
  }
  return { creatingThread, newThread }
}
