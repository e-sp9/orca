// React bindings over the facade: each hook owns one read and drops answers that arrive after
// the screen moved on, so a slow host never paints a stale bot or chat.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodBot,
  PodHostLink,
  PodItemAskMessage,
  PodThread,
  PodTranscript
} from '../core/pod-chat-model'
import { nextPodSequence, type PodHostCardRead } from '../core/pod-answer-state'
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

function usePodReadTarget(facade: PodChatFacade, key: string | null) {
  const target = useMemo(() => ({ facade, key, request: 0, active: false }), [facade, key])
  useLayoutEffect(() => {
    target.active = true
    return () => {
      target.active = false
      target.request += 1
    }
  }, [target])
  return target
}

export function usePodThreads(
  facade: PodChatFacade,
  botId: string | null
): { threads: PodThread[]; reload: () => void } {
  const target = usePodReadTarget(facade, botId)
  const [state, setState] = useState<{ target: typeof target; list: PodThread[] }>()
  const reload = useCallback(() => {
    if (!target.active || !botId) {
      return
    }
    const mine = ++target.request
    void facade
      .listThreads(botId)
      .then((list) => {
        if (target.request === mine) {
          setState({ target, list: orderPodThreads(list) })
        }
      })
      .catch(() => {})
  }, [facade, botId, target])
  useEffect(() => {
    reload()
  }, [reload])
  return { threads: state?.target === target ? state.list : [], reload }
}

export function usePodTranscript(
  facade: PodChatFacade,
  botId: string | null,
  chatId: string | null
): {
  transcript: PodTranscript | null
  read: PodHostCardRead | null
  error: string | null
  reload: () => void
} {
  const target = usePodReadTarget(facade, chatId && JSON.stringify([botId, chatId]))
  const [state, setState] = useState<{
    target: typeof target
    transcript: PodTranscript | null
    read: PodHostCardRead | null
    error: string | null
  }>()
  const close = useRef<(() => void) | undefined>(undefined)
  const reload = useCallback(() => {
    if (!target.active || !chatId) {
      return
    }
    const mine = ++target.request
    const startedSeq = nextPodSequence()
    close.current?.()
    close.current = facade.openTranscript(
      chatId,
      (transcript, snapshot) => {
        if (target.request === mine) {
          setState((previous) => ({
            target,
            transcript,
            read: snapshot
              ? { startedSeq, messages: transcript.messages }
              : previous?.target === target
                ? previous.read
                : null,
            error: null
          }))
        }
      },
      (error) => {
        if (target.request === mine) {
          setState((previous) => ({
            target,
            transcript: previous?.target === target ? previous.transcript : null,
            read: previous?.target === target ? previous.read : null,
            error
          }))
        }
      }
    )
  }, [facade, chatId, target])
  useLayoutEffect(() => {
    reload()
    return () => {
      close.current?.()
      close.current = undefined
    }
  }, [reload])
  return state?.target === target
    ? { transcript: state.transcript, read: state.read, error: state.error, reload }
    : { transcript: null, read: null, error: null, reload }
}

export function usePodItemAsks(
  facade: PodChatFacade,
  botId: string | null,
  chatId: string | null,
  itemsChatId: string | null
): { itemAsks: PodItemAskMessage[]; read: PodHostCardRead | null; reload: () => void } {
  const target = usePodReadTarget(facade, JSON.stringify([botId, chatId, itemsChatId]))
  const [state, setState] = useState<{
    target: typeof target
    asks: PodItemAskMessage[]
    read: PodHostCardRead
  }>()
  const reload = useCallback(() => {
    if (!target.active || !botId || !itemsChatId) {
      return
    }
    const mine = ++target.request
    const startedSeq = nextPodSequence()
    void facade
      .listItemAsks(botId, itemsChatId)
      .then((asks) => {
        if (target.request === mine) {
          setState({ target, asks, read: { startedSeq, messages: asks } })
        }
      })
      .catch(() => {})
  }, [facade, botId, itemsChatId, target])
  useEffect(() => {
    reload()
  }, [reload])
  return state?.target === target
    ? { itemAsks: state.asks, read: state.read, reload }
    : { itemAsks: [], read: null, reload }
}
