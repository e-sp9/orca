import { threadsJa } from '../locales/pod-threads-ja'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import {
  POD_NEW_CHAT_BOT_MISSING,
  POD_NEW_CHAT_OFFLINE,
  podThreadStartFailureText
} from '../core/pod-thread-start-failure'

export function usePodThreadCreation({
  facade,
  selectedBotId,
  screen,
  hasBot,
  reloadThreads,
  showToast,
  onCreated
}: {
  facade: PodChatFacade
  selectedBotId: string | null
  screen: string
  hasBot: (botId: string) => boolean
  reloadThreads: () => void
  showToast: (message: string) => void
  onCreated: (botId: string, chatId: string) => void
}) {
  const inFlight = useRef(false)
  const [creatingBotId, setCreatingBotId] = useState<string | null>(null)
  const visit = useMemo(() => ({ screen }), [screen])
  const latest = useRef({ facade, visit, selectedBotId, reloadThreads, hasBot, onCreated })
  useLayoutEffect(() => {
    latest.current = { facade, visit, selectedBotId, reloadThreads, hasBot, onCreated }
  }, [facade, visit, selectedBotId, reloadThreads, hasBot, onCreated])

  const newThread = async (botId: string) => {
    if (inFlight.current) {
      return
    }
    const started = latest.current
    const host = started.facade.getHost()
    if (!started.hasBot(botId)) {
      showToast(POD_NEW_CHAT_BOT_MISSING)
      return
    }
    if (host.state !== 'connected') {
      showToast(POD_NEW_CHAT_OFFLINE)
      return
    }
    inFlight.current = true
    setCreatingBotId(botId)
    try {
      const created = await started.facade.startThread(botId)
      const current = latest.current
      const currentHost = current.facade.getHost()
      if (currentHost.hostId !== host.hostId) {
        return
      }
      if (!current.hasBot(botId)) {
        showToast(POD_NEW_CHAT_BOT_MISSING)
        return
      }
      const sameRoute = current.facade === started.facade && currentHost.epoch === host.epoch
      if (sameRoute && current.selectedBotId === botId) {
        current.reloadThreads()
      }
      if (sameRoute && current.visit === started.visit) {
        current.onCreated(botId, created)
      } else {
        showToast(threadsJa.created)
      }
    } catch (failure) {
      if (latest.current.facade.getHost().hostId === host.hostId) {
        showToast(podThreadStartFailureText(failure))
      }
    } finally {
      inFlight.current = false
      setCreatingBotId(null)
    }
  }
  return { creatingThread: creatingBotId !== null, creatingBotId, newThread }
}
