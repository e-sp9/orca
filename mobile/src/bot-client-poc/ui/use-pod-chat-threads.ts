// The open bot's chats and which one is shown. A chat deleted, hidden or closed from here leaves the
// lists in the same update that moves the screen to Home, so the composer never sends to it and a
// remembered pick or a just-made chat can't bring it back as a ghost row.
import { useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podSwitchableThreads } from '../core/pod-thread-switch'
import { POD_NO_THREAD_CHANGES, usePodThreads, type PodThreadChanges } from './use-pod-thread-list'

/** How a chat left the shown lists: deleted on the host, hidden here, or its tab closed. */
export type PodThreadRemoval = 'deleted' | 'hidden' | 'closed'

function threadIds(thread: PodThread): string[] {
  return thread.chatId === thread.itemsChatId
    ? [thread.chatId]
    : [thread.chatId, thread.itemsChatId]
}

export function usePodChatThreads(
  facade: PodChatFacade,
  bot: PodBot | null,
  readThreads: PodChatFacade['listThreads']
) {
  const selectedBotId = bot?.id ?? null
  const [chatChoice, setChatChoice] = useState<{
    botId: string
    chatId: string
    thread?: PodThread
  } | null>(null)
  const [createdByBot, setCreatedByBot] = useState<ReadonlyMap<string, readonly string[]>>(
    () => new Map()
  )
  const [settledByBot, setSettledByBot] = useState<ReadonlyMap<string, PodThreadChanges>>(
    () => new Map()
  )
  const changesOf = (botId: string | null) =>
    (botId ? settledByBot.get(botId) : undefined) ?? POD_NO_THREAD_CHANGES
  const changes = changesOf(selectedBotId)
  const { threads, loaded, failed, reload, reloadLive } = usePodThreads(
    facade,
    selectedBotId,
    changes,
    readThreads
  )
  const { gone } = changes
  const choice =
    chatChoice?.botId === selectedBotId && !gone.has(chatChoice.chatId) ? chatChoice : null
  const homeThread = threads.find((thread) => thread.home)
  const chatId = choice?.chatId ?? homeThread?.chatId ?? bot?.homeChatId ?? null
  const createdIds = ((selectedBotId && createdByBot.get(selectedBotId)) || []).filter(
    (id) => !gone.has(id)
  )
  const pendingIds = createdIds.filter((id) => !threads.some((thread) => thread.chatId === id))
  if (selectedBotId && pendingIds.length !== (createdByBot.get(selectedBotId)?.length ?? 0)) {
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

  /** Takes a chat off the shown lists; the screen moves to Home when it was the one shown. */
  const removeThread = (botId: string, removed: PodThread, how: PodThreadRemoval) => {
    const ids = threadIds(removed)
    if (how === 'deleted' || (how === 'closed' && removed.tab === true)) {
      setSettledByBot((previous) => {
        const current = previous.get(botId) ?? POD_NO_THREAD_CHANGES
        const next =
          how === 'deleted'
            ? { ...current, gone: new Set([...current.gone, ...ids]) }
            : {
                ...current,
                closedTabIds: new Map(current.closedTabIds).set(
                  removed.itemsChatId,
                  (current.closedTabIds.get(removed.itemsChatId) ?? 0) + 1
                )
              }
        return new Map(previous).set(botId, next)
      })
    }
    setCreatedByBot((previous) => {
      const list = previous.get(botId)
      if (!list?.some((id) => ids.includes(id))) {
        return previous
      }
      const next = new Map(previous)
      const left = list.filter((id) => !ids.includes(id))
      if (left.length) {
        next.set(botId, left)
      } else {
        next.delete(botId)
      }
      return next
    })
    setChatChoice((previous) =>
      previous?.botId === botId && ids.includes(previous.chatId) ? null : previous
    )
  }

  return {
    history: { threads: switchable, loaded, failed, reload },
    reloadLive,
    thread,
    chatId,
    itemsChatId,
    /** Chats made here that the host hasn't listed yet: open as this phone's own tabs. */
    pendingIds,
    changesOf,
    removeThread,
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
