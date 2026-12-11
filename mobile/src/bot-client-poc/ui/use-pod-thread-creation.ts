import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'

export const POD_NEW_CHAT_OFFLINE = '接続先につながると、新しいチャットを始められます'

export function usePodThreadCreation({
  facade,
  selectedBotId,
  screen,
  generation = '',
  connected = true,
  nameOf = () => null,
  reloadThreads,
  showToast,
  onCreated
}: {
  facade: PodChatFacade
  selectedBotId: string | null
  screen: string
  /** The host connection the request goes over: a reply from an earlier one changes no screen. */
  generation?: string
  connected?: boolean
  nameOf?: (botId: string) => string | null
  reloadThreads: () => void
  showToast: (message: string) => void
  onCreated: (botId: string, chatId: string) => void
}) {
  const inFlight = useRef(false)
  const [creatingBotId, setCreatingBotId] = useState<string | null>(null)
  const visit = useMemo(() => ({ screen }), [screen])
  const latest = useRef({ facade, visit, generation, selectedBotId, reloadThreads, nameOf })
  useLayoutEffect(() => {
    latest.current = { facade, visit, generation, selectedBotId, reloadThreads, nameOf }
  }, [facade, visit, generation, selectedBotId, reloadThreads, nameOf])

  /** Starts a new chat with `botId`: every caller names the bot it shows or the one picked. */
  const newThread = async (botId: string) => {
    if (inFlight.current) {
      return
    }
    if (!connected) {
      showToast(POD_NEW_CHAT_OFFLINE)
      return
    }
    inFlight.current = true
    setCreatingBotId(botId)
    const sameHost = () =>
      latest.current.facade === facade && latest.current.generation === generation
    const stillHere = () => sameHost() && latest.current.visit === visit
    try {
      const created = await facade.startThread(botId)
      if (sameHost() && latest.current.selectedBotId === botId) {
        latest.current.reloadThreads()
      }
      if (stillHere()) {
        onCreated(botId, created)
      } else if (sameHost()) {
        // The sheet closed (or the screen moved) while it was made: say so, and leave the screen be.
        const name = latest.current.nameOf(botId)
        showToast(name ? `${name} に新しいチャットを作りました` : '新しいチャットを作りました')
      }
    } catch (failure) {
      // A failure is said even when the screen changed while waiting (a search opened): only
      // another host's screen has nothing to do with it.
      if (sameHost()) {
        showToast(failure instanceof Error ? failure.message : '新しいチャットを作れませんでした')
      }
    } finally {
      inFlight.current = false
      setCreatingBotId(null)
    }
  }
  return { creatingThread: creatingBotId !== null, creatingBotId, newThread }
}
