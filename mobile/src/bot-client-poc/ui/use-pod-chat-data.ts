// React bindings over the facade: each hook owns one read and drops answers that arrive after
// the screen moved on, so a slow host never paints a stale bot or chat. A newer read, a new scope
// or leaving the screen aborts the older read's repeats; each read starts again when the host link
// comes back (reconnected, or switched between Direct and Relay).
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
import { podLinkRenewed, podReadFailure, type PodReadFailure } from '../core/pod-read-recovery'

export function usePodHost(facade: PodChatFacade): PodHostLink {
  const [host, setHost] = useState(() => facade.getHost())
  useEffect(() => {
    setHost(facade.getHost())
    return facade.subscribeHost(() => setHost(facade.getHost()))
  }, [facade])
  return host
}

/** Calls `onRenew` each time the host link comes back: into connected, or onto another connection
 *  while connected (a Direct ⇄ Relay switch, a replacement session). */
export function usePodLinkRenewal(facade: PodChatFacade, onRenew: () => void): void {
  const latest = useRef(onRenew)
  useEffect(() => {
    latest.current = onRenew
  }, [onRenew])
  useEffect(() => {
    let last = facade.getHost()
    return facade.subscribeHost(() => {
      const next = facade.getHost()
      const renewed = podLinkRenewed(last, next)
      last = next
      if (renewed) {
        latest.current()
      }
    })
  }, [facade])
}

export type PodBotsRead = {
  bots: PodBot[]
  /** A read is out: the first, one after a reconnect, or a retry. */
  loading: boolean
  /** A pull to refresh is out. */
  refreshing: boolean
  /** The newest read failed after its repeats; `bots` stay the last ones read. */
  error: PodReadFailure | null
  /** Reads again quietly: after an answer, a new message, a reconnect. */
  reload: () => void
  /** The 再試行 button: clears the failure and reads again. */
  retry: () => void
  /** Pull to refresh: a retry that shows the pull's spinner. */
  refresh: () => void
}

type PodBotsState = Pick<PodBotsRead, 'bots' | 'loading' | 'refreshing' | 'error'>

export function usePodBots(facade: PodChatFacade): PodBotsRead {
  const [state, setState] = useState<PodBotsState>({
    bots: [],
    loading: true,
    refreshing: false,
    error: null
  })
  const current = useRef<AbortController | null>(null)
  const read = useCallback(
    (how: 'quiet' | 'retry' | 'pull') => {
      current.current?.abort()
      const mine = new AbortController()
      current.current = mine
      setState((previous) => ({
        ...previous,
        loading: true,
        refreshing: how === 'pull',
        // A quiet read keeps a failure shown over a list until it answers; an empty list shows
        // loading instead, never a failure beside "no bots".
        error: how === 'quiet' && previous.bots.length > 0 ? previous.error : null
      }))
      facade.listBots(mine.signal).then(
        (bots) => {
          if (current.current === mine) {
            setState({ bots, loading: false, refreshing: false, error: null })
          }
        },
        (error: unknown) => {
          if (current.current === mine) {
            setState((previous) => ({
              ...previous,
              loading: false,
              refreshing: false,
              error: podReadFailure(error)
            }))
          }
        }
      )
    },
    [facade]
  )
  const reload = useCallback(() => read('quiet'), [read])
  const retry = useCallback(() => read('retry'), [read])
  const refresh = useCallback(() => read('pull'), [read])
  useEffect(() => {
    read('quiet')
    return () => {
      current.current?.abort()
      current.current = null
    }
  }, [read])
  usePodLinkRenewal(facade, reload)
  return { ...state, reload, retry, refresh }
}

type PodReadTarget = {
  facade: PodChatFacade
  key: string | null
  request: number
  active: boolean
  /** The newest read's abort: a newer read, a new scope or unmounting stops its repeats. */
  reading: AbortController | null
}

function usePodReadTarget(facade: PodChatFacade, key: string | null): PodReadTarget {
  const target = useMemo<PodReadTarget>(
    () => ({ facade, key, request: 0, active: false, reading: null }),
    [facade, key]
  )
  useLayoutEffect(() => {
    target.active = true
    return () => {
      target.active = false
      target.request += 1
      target.reading?.abort()
      target.reading = null
    }
  }, [target])
  return target
}

/** Starts the target's newest read: its request number and the signal that stops it. */
function beginPodRead(target: PodReadTarget): { mine: number; signal: AbortSignal } {
  target.reading?.abort()
  const reading = new AbortController()
  target.reading = reading
  target.request += 1
  return { mine: target.request, signal: reading.signal }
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
    const { mine, signal } = beginPodRead(target)
    void facade
      .listThreads(botId, signal)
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
  usePodLinkRenewal(facade, reload)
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
  // The stream itself moves to the new connection with the client; only a chat that failed reopens.
  const failed = state?.target === target && state.error !== null
  const failedNow = useRef(failed)
  useEffect(() => {
    failedNow.current = failed
  }, [failed])
  const reopenFailed = useCallback(() => {
    if (failedNow.current) {
      reload()
    }
  }, [reload])
  usePodLinkRenewal(facade, reopenFailed)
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
    const { mine, signal } = beginPodRead(target)
    const startedSeq = nextPodSequence()
    void facade
      .listItemAsks(botId, itemsChatId, signal)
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
  usePodLinkRenewal(facade, reload)
  return state?.target === target
    ? { itemAsks: state.asks, read: state.read, reload }
    : { itemAsks: [], read: null, reload }
}
