// The open bot's chats and which one is shown. A chat deleted, hidden or closed from here leaves the
// lists in the same update that moves the screen to Home, so the composer never sends to it and a
// remembered pick or a just-made chat can't bring it back as a ghost row.
import { useLayoutEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podSwitchableThreads } from '../core/pod-thread-switch'
import { usePodThreads } from './use-pod-chat-data'

/** How a chat left the shown lists: deleted on the host, hidden here, or its tab closed. */
export type PodThreadRemoval = 'deleted' | 'hidden' | 'closed'

function threadIds(thread: PodThread): string[] {
  return thread.chatId === thread.itemsChatId
    ? [thread.chatId]
    : [thread.chatId, thread.itemsChatId]
}

/** The host's list with what this screen already knows: deleted chats gone, tabs it closed shown
 *  closed until a read made after the close says so itself. */
export function podLocallySettled(
  listed: readonly PodThread[],
  gone: ReadonlySet<string>,
  untabbed: ReadonlySet<string>
): readonly PodThread[] {
  if (gone.size === 0 && untabbed.size === 0) {
    return listed
  }
  return listed.flatMap((thread) => {
    if (threadIds(thread).some((id) => gone.has(id))) {
      return []
    }
    return untabbed.has(thread.itemsChatId) ? [{ ...thread, tab: false }] : [thread]
  })
}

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
  // Deleted while this screen is up: a read that left before the delete must not bring it back.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set())
  // Desktop tabs closed from here, by stable chat id: null while the close is out, then the list
  // that was shown when it settled (the next read replaces the override).
  const [untabbed, setUntabbed] = useState<ReadonlyMap<string, readonly PodThread[] | null>>(
    () => new Map()
  )
  const { threads: listed, loaded, failed, reload } = usePodThreads(facade, selectedBotId)
  const listedNow = useRef(listed)
  useLayoutEffect(() => {
    listedNow.current = listed
  }, [listed])
  const closing = new Set(
    [...untabbed].flatMap(([id, at]) => (at === null || at === listed ? [id] : []))
  )
  const threads = podLocallySettled(listed, gone, closing)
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
    if (how === 'deleted') {
      setGone((previous) => new Set([...previous, ...ids]))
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
    if (how === 'closed' && removed.tab === true && facade.closeThreadTab) {
      setUntabbed((previous) => new Map(previous).set(removed.itemsChatId, null))
    }
  }

  /** The desktop answered a tab close: a refused one shows the tab again. */
  const settleTabClose = (removed: PodThread, closed: boolean) => {
    setUntabbed((previous) => {
      const next = new Map(previous)
      if (closed) {
        next.set(removed.itemsChatId, listedNow.current)
      } else {
        next.delete(removed.itemsChatId)
      }
      return next
    })
  }

  return {
    history: { threads: switchable, loaded, failed, reload },
    thread,
    chatId,
    itemsChatId,
    /** Chats made here that the host hasn't listed yet: open as this phone's own tabs. */
    pendingIds,
    /** Chats deleted from here, which no read shows again. */
    gone,
    removeThread,
    settleTabClose,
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
