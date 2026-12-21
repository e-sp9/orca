// React bindings over the facade: each hook owns one read and drops answers that arrive after
// the screen moved on, so a slow host never paints a stale bot or chat. A newer read, a new scope
// or leaving the screen aborts the older read's repeats; each read starts again when the host link
// comes back (reconnected, or switched between Direct and Relay).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodHostLink,
  PodItemAskMessage,
  PodMessage,
  PodTranscript
} from '../core/pod-chat-model'
import { nextPodSequence, type PodHostCardRead } from '../core/pod-answer-state'
import { podReplyArrival } from '../core/pod-reply-arrival'
import { samePodReplyTurns } from '../core/pod-reply-turns'
import { podLinkRenewed } from '../core/pod-read-recovery'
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
          setState((previous) => {
            const prior = previous?.target === target ? previous : null
            const last = prior?.transcript
            // A turn can end without a row changing (its record is off a long chat's page), and
            // what it ended with decides what is read aloud.
            if (
              !snapshot &&
              prior &&
              !prior.error &&
              last &&
              last.fence === transcript.fence &&
              last.ended === transcript.ended &&
              last.replying === transcript.replying &&
              last.messages.length === transcript.messages.length &&
              last.messages.every((message, index) => message === transcript.messages[index]) &&
              samePodReplyTurns(last.replyTurns, transcript.replyTurns)
            ) {
              return previous
            }
            return {
              target,
              transcript: snapshot
                ? transcript
                : { ...transcript, arrival: podReplyArrival(last, transcript) },
              read: snapshot
                ? { startedSeq, messages: transcript.messages }
                : (prior?.read ?? null),
              error: null
            }
          })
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
  itemMedia: PodMessage[]
  read: PodHostCardRead | null
  reload: () => void
  retry: () => void
} {
  const target = usePodReadTarget(facade, JSON.stringify([botId, chatId, itemsChatId]))
  const [state, setState] = useState<{
    target: typeof target
    asks: PodItemAskMessage[]
    itemMedia: PodMessage[]
    read: PodHostCardRead
  }>()
  const readItems = useCallback(
    function read(force: boolean) {
      if (
        !target.active ||
        !botId ||
        !itemsChatId ||
        (!force && deferPodReload(target, () => read(false)))
      ) {
        return
      }
      const { mine, signal } = beginPodRead(target)
      const startedSeq = nextPodSequence()
      let media: PodMessage[] | undefined
      void facade
        .listItemAsks(botId, itemsChatId, signal, (rows) => {
          if (target.request === mine) {
            media = rows
            setState((previous) =>
              previous?.target === target && previous.read.startedSeq === startedSeq
                ? { ...previous, itemMedia: rows }
                : previous
            )
          }
        })
        .then((asks) => {
          if (target.request === mine) {
            // The whole waiting list of this chat: an item it leaves out no longer waits.
            const initial = media
            setState((previous) => ({
              target,
              asks,
              itemMedia: initial ?? (previous?.target === target ? previous.itemMedia : []),
              read: { startedSeq, messages: asks, itemsChatId }
            }))
          }
        })
        .catch(() => {})
        .then(() => {
          finishPodRead(target, mine)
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
    ? { itemAsks: state.asks, itemMedia: state.itemMedia, read: state.read, reload, retry }
    : { itemAsks: [], itemMedia: [], read: null, reload, retry }
}
