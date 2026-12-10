// React bindings over the facade: each hook owns one read and drops answers that arrive after
// the screen moved on, so a slow host never paints a stale bot or chat. A newer read, a new scope
// or leaving the screen aborts the older read's repeats; each read starts again when the host link
// comes back (reconnected, or switched between Direct and Relay).
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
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

import {
  beginPodRead,
  deferPodReload,
  finishPodRead,
  usePodReadTarget
} from './use-pod-read-target'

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
  loaded: boolean
  /** A read is out: the first, one after a reconnect, or a retry. */
  loading: boolean
  /** A pull to refresh is out. */
  refreshing: boolean
  /** The newest read failed after its repeats; `bots` stay the last ones read. */
  error: PodReadFailure | null
  /** Reads again quietly after an answer or a conversation update. */
  reload: () => void
  /** The 再試行 button: clears the failure and reads again. */
  retry: () => void
  /** Pull to refresh: a retry that shows the pull's spinner. */
  refresh: () => void
}

type PodBotsState = Omit<PodBotsRead, 'reload' | 'retry' | 'refresh'> & { facade: PodChatFacade }

function initialBots(facade: PodChatFacade): PodBotsState {
  return { facade, bots: [], loaded: false, loading: true, refreshing: false, error: null }
}

export function usePodBots(facade: PodChatFacade): PodBotsRead {
  const [stored, setState] = useState(() => initialBots(facade))
  const state = stored.facade === facade ? stored : initialBots(facade)
  const target = usePodReadTarget(facade, null)
  const readBots = useCallback(
    function read(how: 'quiet' | 'retry' | 'pull' | 'renew') {
      if (!target.active || (how === 'quiet' && deferPodReload(target))) {
        return
      }
      const { mine, signal } = beginPodRead(target)
      setState((stored) => {
        const previous = stored.facade === facade ? stored : initialBots(facade)
        return {
          ...previous,
          loading: true,
          refreshing: how === 'pull' || (how === 'renew' && previous.refreshing),
          error:
            how === 'quiet' || (how === 'renew' && previous.bots.length > 0) ? previous.error : null
        }
      })
      void facade
        .listBots(signal)
        .then(
          (bots) => {
            if (target.request === mine) {
              setState({
                facade,
                bots,
                loaded: true,
                loading: false,
                refreshing: false,
                error: null
              })
            }
          },
          (error: unknown) => {
            if (target.request === mine) {
              setState((previous) => ({
                ...previous,
                loading: false,
                refreshing: false,
                error: podReadFailure(error)
              }))
            }
          }
        )
        .then(() => {
          if (finishPodRead(target, mine)) {
            read('quiet')
          }
        })
    },
    [facade, target]
  )
  const reload = useCallback(() => readBots('quiet'), [readBots])
  const retry = useCallback(() => readBots('retry'), [readBots])
  const refresh = useCallback(() => readBots('pull'), [readBots])
  const renew = useCallback(() => readBots('renew'), [readBots])
  useEffect(() => {
    reload()
  }, [reload])
  usePodLinkRenewal(facade, renew)
  return { ...state, reload, retry, refresh }
}

export function usePodConversationReload(
  transcript: PodTranscript | null,
  scope: string,
  reload: () => void
): void {
  const reloadLists = useEffectEvent(reload)
  const previous = useRef<{ scope: string; hadActivity: boolean } | null>(null)
  const messages = transcript?.messages
  const pending =
    messages?.filter(
      (message) =>
        (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
    ).length ?? 0
  const lastId = messages?.[messages.length - 1]?.id
  const replying = transcript?.replying ?? false
  const hasTranscript = transcript !== null
  useEffect(() => {
    const hadActivity = previous.current?.scope === scope && previous.current.hadActivity
    const hasActivity = lastId !== undefined || replying
    previous.current = { scope, hadActivity: hasActivity }
    if (!hasTranscript || (!hasActivity && !hadActivity)) {
      return
    }
    const timer = setTimeout(() => reloadLists(), 400)
    return () => clearTimeout(timer)
  }, [scope, hasTranscript, pending, lastId, replying])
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
): {
  itemAsks: PodItemAskMessage[]
  read: PodHostCardRead | null
  reload: () => void
  retry: () => void
} {
  const target = usePodReadTarget(facade, JSON.stringify([botId, chatId, itemsChatId]))
  const [state, setState] = useState<{
    target: typeof target
    asks: PodItemAskMessage[]
    read: PodHostCardRead
  }>()
  const readItems = useCallback(
    function read(force: boolean) {
      if (!target.active || !botId || !itemsChatId || (!force && deferPodReload(target))) {
        return
      }
      const { mine, signal } = beginPodRead(target)
      const startedSeq = nextPodSequence()
      void facade
        .listItemAsks(botId, itemsChatId, signal)
        .then((asks) => {
          if (target.request === mine) {
            // The whole waiting list of this chat: an item it leaves out no longer waits.
            setState({ target, asks, read: { startedSeq, messages: asks, itemsChatId } })
          }
        })
        .catch(() => {})
        .then(() => {
          if (finishPodRead(target, mine)) {
            read(false)
          }
        })
    },
    [facade, botId, itemsChatId, target]
  )
  const reload = useCallback(() => readItems(false), [readItems])
  const retry = useCallback(() => readItems(true), [readItems])
  useEffect(() => {
    reload()
  }, [reload])
  usePodLinkRenewal(facade, retry)
  return state?.target === target
    ? { itemAsks: state.asks, read: state.read, reload, retry }
    : { itemAsks: [], read: null, reload, retry }
}
