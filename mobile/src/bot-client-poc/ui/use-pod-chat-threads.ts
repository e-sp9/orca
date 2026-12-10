import { useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podSwitchableThreads } from '../core/pod-thread-switch'
import { usePodThreads } from './use-pod-chat-data'

export function usePodChatThreads(facade: PodChatFacade, bot: PodBot | null) {
  const selectedBotId = bot?.id ?? null
  const [chatChoice, setChatChoice] = useState<{
    botId: string
    chatId: string
    thread?: PodThread
  } | null>(null)
  const [createdByBot, setCreatedByBot] = useState<ReadonlyMap<string, readonly string[]>>(
    () => new Map()
  )
  const { threads, loaded, failed, reload } = usePodThreads(facade, selectedBotId)
  const choice = chatChoice?.botId === selectedBotId ? chatChoice : null
  const homeThread = threads.find((thread) => thread.home)
  const chatId = choice?.chatId ?? homeThread?.chatId ?? bot?.homeChatId ?? null
  const createdIds = (selectedBotId && createdByBot.get(selectedBotId)) || []
  const pendingIds = createdIds.filter((id) => !threads.some((thread) => thread.chatId === id))
  if (selectedBotId && pendingIds.length !== createdIds.length) {
    const next = new Map(createdByBot)
    if (pendingIds.length) {
      next.set(selectedBotId, pendingIds)
    } else {
      next.delete(selectedBotId)
    }
    setCreatedByBot(next)
  }
  const switchable = podSwitchableThreads(
    threads,
    bot?.homeChatId ?? null,
    choice?.thread ?? null,
    pendingIds
  )
  const thread = switchable.find((each) => each.chatId === chatId) ?? null
  const itemsChatId =
    threads.find((each) => each.chatId === chatId)?.itemsChatId ??
    choice?.thread?.itemsChatId ??
    null

  const chatCount =
    loaded && !failed ? switchable.length : Math.max(switchable.length, bot?.chatCount ?? 0)

  return {
    history: { threads: switchable, loaded, failed, reload },
    profileChatCount: threads.length || null,
    thread,
    chatId,
    itemsChatId,
    chatCount,
    resetChoice: () => setChatChoice(null),
    pickChoice: (botId: string, picked: PodThread) =>
      setChatChoice({ botId, chatId: picked.chatId, thread: picked }),
    addCreated: (botId: string, created: string) => {
      setCreatedByBot((previous) =>
        new Map(previous).set(botId, [...(previous.get(botId) ?? []), created])
      )
      setChatChoice({ botId, chatId: created })
    }
  }
}
