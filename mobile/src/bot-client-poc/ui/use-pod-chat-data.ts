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

/** The open chat's stream; `receivedAt` is when its latest copy arrived (a fresh read of its cards). */
export function usePodTranscript(
  facade: PodChatFacade,
  chatId: string | null
): { transcript: PodTranscript | null; receivedAt: number | null; error: string | null } {
  const [state, setState] = useState<{
    chatId: string | null
    transcript: PodTranscript | null
    receivedAt: number | null
    error: string | null
  }>({ chatId: null, transcript: null, receivedAt: null, error: null })
  useEffect(() => {
    if (!chatId) {
      return
    }
    setState({ chatId, transcript: null, receivedAt: null, error: null })
    return facade.openTranscript(
      chatId,
      (transcript) => setState({ chatId, transcript, receivedAt: Date.now(), error: null }),
      (error) => setState((previous) => ({ ...previous, chatId, error }))
    )
  }, [facade, chatId])
  return state.chatId === chatId
    ? { transcript: state.transcript, receivedAt: state.receivedAt, error: state.error }
    : { transcript: null, receivedAt: null, error: null }
}

/**
 * The bot's items waiting on the owner in one chat; nothing until that chat is known. `readAt` is when
 * the read behind them was asked for, so a later answer can tell a fresh read from an older one.
 */
export function usePodItemAsks(
  facade: PodChatFacade,
  botId: string | null,
  itemsChatId: string | null
): { itemAsks: PodItemAskMessage[]; readAt: number | null; reload: () => void } {
  const [state, setState] = useState<{
    key: string | null
    asks: PodItemAskMessage[]
    readAt: number | null
  }>({ key: null, asks: [], readAt: null })
  const key = botId && itemsChatId ? `${botId}\u0000${itemsChatId}` : null
  const ask = useRef(0)
  const reload = useCallback(() => {
    if (!botId || !itemsChatId || !key) {
      return
    }
    const mine = ++ask.current
    const readAt = Date.now()
    void facade
      .listItemAsks(botId, itemsChatId)
      .then((asks) => {
        if (ask.current === mine) {
          setState({ key, asks, readAt })
        }
      })
      // A failed read keeps the cards already shown; the next reload tries again.
      .catch(() => {})
  }, [facade, botId, itemsChatId, key])
  useEffect(() => {
    reload()
  }, [reload])
  return state.key === key
    ? { itemAsks: state.asks, readAt: state.readAt, reload }
    : { itemAsks: [], readAt: null, reload }
}
