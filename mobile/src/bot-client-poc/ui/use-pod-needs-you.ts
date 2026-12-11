import { useCallback, useEffect, useState } from 'react'
import { podNeedsYouElsewhere, podNeedsYouInOtherChats } from '../core/pod-bot-list'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import { usePodLinkRenewal } from './use-pod-chat-data'
import { beginPodRead, usePodReadTarget } from './use-pod-read-target'

export function usePodNeedsYou(options: {
  facade: PodChatFacade
  bot: PodBot | null
  bots: readonly PodBot[]
  chatId: string | null
  itemsChatId: string | null
  connected: boolean
  reloadItems: () => void
}) {
  const { facade, bot, bots, chatId, itemsChatId, connected, reloadItems } = options
  const botId = bot?.id ?? null
  const staleDays = bot?.itemStaleDays ?? null
  const { counts, countsReady, reload } = usePodThreadCounts(facade, botId, staleDays)
  useEffect(() => {
    reload()
  }, [reload, bots])
  useEffect(() => {
    if (!botId || !connected || facade.source === 'mock') {
      return
    }
    const timer = setInterval(() => {
      reload()
      reloadItems()
    }, 30_000)
    return () => clearInterval(timer)
  }, [botId, connected, facade, reload, reloadItems])

  // After /clear, only the chat tree can resolve the live session to its stable item scope.
  const otherChats = chatId && !itemsChatId ? 0 : podNeedsYouInOtherChats(counts, itemsChatId)
  return {
    counts,
    countsReady,
    otherChats,
    needsElsewhere: podNeedsYouElsewhere(bots, botId, otherChats),
    reloadNeedsByChat: reload
  }
}

export function usePodThreadCounts(
  facade: PodChatFacade,
  botId: string | null,
  staleDays: number | null
) {
  const target = usePodReadTarget(facade, JSON.stringify([botId, staleDays]))
  const [state, setState] = useState<{
    target: typeof target
    counts: ReadonlyMap<string, number> | null
    ready: boolean
  }>()
  const reload = useCallback(() => {
    if (!target.active || !botId) {
      return
    }
    const { mine, signal } = beginPodRead(target)
    setState((previous) => ({
      target,
      counts: previous?.target === target ? previous.counts : null,
      ready: false
    }))
    void facade
      .listNeedsYouByChat(botId, staleDays, signal)
      .then((counts) => {
        if (target.request === mine) {
          setState({ target, counts, ready: counts !== null })
        }
      })
      .catch(() => {})
  }, [facade, botId, staleDays, target])
  usePodLinkRenewal(facade, reload)
  const current = state?.target === target ? state : undefined
  return { counts: current?.counts ?? null, countsReady: current?.ready ?? false, reload }
}
