// React bindings over the facade: each hook owns one read and drops answers that arrive after
// the screen moved on, so a slow host never paints a stale bot or chat.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodBot,
  PodHostLink,
  PodItemAskMessage,
  PodThread,
  PodTranscript
} from '../core/pod-chat-model'
import { orderPodThreads } from '../core/pod-bot-list'

export function usePodHost(facade: PodChatFacade): PodHostLink {
  const [host, setHost] = useState(() => facade.getHost())
  useEffect(() => {
    setHost(facade.getHost())
    return facade.subscribeHost(() => setHost(facade.getHost()))
  }, [facade])
  return host
}

export function usePodBots(facade: PodChatFacade): {
  bots: PodBot[]
  loading: boolean
  error: string | null
  reload: () => void
} {
  const [state, setState] = useState<{ bots: PodBot[]; loading: boolean; error: string | null }>({
    bots: [],
    loading: true,
    error: null
  })
  const ask = useRef(0)
  const reload = useCallback(() => {
    const mine = ++ask.current
    facade
      .listBots()
      .then((bots) => {
        if (ask.current === mine) {
          setState({ bots, loading: false, error: null })
        }
      })
      .catch((error: unknown) => {
        if (ask.current === mine) {
          setState((previous) => ({
            ...previous,
            loading: false,
            error: error instanceof Error ? error.message : 'Bot 一覧を読めませんでした'
          }))
        }
      })
  }, [facade])
  useEffect(() => {
    reload()
  }, [reload])
  return { ...state, reload }
}

export function usePodThreads(
  facade: PodChatFacade,
  botId: string | null
): { threads: PodThread[]; reload: () => void } {
  const [threads, setThreads] = useState<{ botId: string | null; list: PodThread[] }>({
    botId: null,
    list: []
  })
  const ask = useRef(0)
  const reload = useCallback(() => {
    if (!botId) {
      return
    }
    const mine = ++ask.current
    void facade
      .listThreads(botId)
      .then((list) => {
        if (ask.current === mine) {
          setThreads({ botId, list: orderPodThreads(list) })
        }
      })
      .catch(() => {})
  }, [facade, botId])
  useEffect(() => {
    reload()
  }, [reload])
  return { threads: threads.botId === botId ? threads.list : [], reload }
}

export function usePodTranscript(
  facade: PodChatFacade,
  chatId: string | null
): { transcript: PodTranscript | null; error: string | null } {
  const [state, setState] = useState<{
    chatId: string | null
    transcript: PodTranscript | null
    error: string | null
  }>({ chatId: null, transcript: null, error: null })
  useEffect(() => {
    if (!chatId) {
      return
    }
    setState({ chatId, transcript: null, error: null })
    return facade.openTranscript(
      chatId,
      (transcript) => setState({ chatId, transcript, error: null }),
      (error) => setState((previous) => ({ ...previous, chatId, error }))
    )
  }, [facade, chatId])
  return state.chatId === chatId
    ? { transcript: state.transcript, error: state.error }
    : { transcript: null, error: null }
}

/** The bot's items waiting on the owner in one chat; nothing until that chat is known. */
export function usePodItemAsks(
  facade: PodChatFacade,
  botId: string | null,
  itemsChatId: string | null
): { itemAsks: PodItemAskMessage[]; reload: () => void } {
  const [state, setState] = useState<{ key: string | null; asks: PodItemAskMessage[] }>({
    key: null,
    asks: []
  })
  const key = botId && itemsChatId ? `${botId}\u0000${itemsChatId}` : null
  const ask = useRef(0)
  const reload = useCallback(() => {
    if (!botId || !itemsChatId || !key) {
      return
    }
    const mine = ++ask.current
    void facade
      .listItemAsks(botId, itemsChatId)
      .then((asks) => {
        if (ask.current === mine) {
          setState({ key, asks })
        }
      })
      // A failed read keeps the cards already shown; the next reload tries again.
      .catch(() => {})
  }, [facade, botId, itemsChatId, key])
  useEffect(() => {
    reload()
  }, [reload])
  return { itemAsks: state.key === key ? state.asks : [], reload }
}
