// The bot list over the facade: the whole list's read (each bot's chats with it), and a read of
// just the bots a host notice named. Each bot shows the newest read of its chats, whichever read
// that was, so a slow whole-list read never paints over a bot read after it began; a chat deleted
// here leaves every count at once.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { recomputeOn } from '../../hooks/recompute-on'
import { podBotWithThreads, podBotWithoutChats } from '../core/pod-bot-activity'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import { podReadFailure, type PodReadFailure } from '../core/pod-read-recovery'
import { usePodLinkRenewal } from './use-pod-chat-data'
import {
  beginPodRead,
  deferPodReload,
  finishPodRead,
  usePodReadTarget
} from './use-pod-read-target'

export type PodBotsRead = {
  bots: PodBot[]
  loaded: boolean
  /** A read is out: the first, one after a reconnect, or a retry. */
  loading: boolean
  /** A pull to refresh is out. */
  pictureRetry: number
  refreshing: boolean
  /** The newest read failed after its repeats; `bots` stay the last ones read. */
  error: PodReadFailure | null
  /** Reads again quietly after an answer or a conversation update. */
  reload: () => void
  /** Reads just these bots' chats again (what a host notice named): their counts, replies and
   *  workers. A bot the list doesn't have yet reads the whole list. */
  refreshBots: (botIds: readonly string[]) => void
  forgetThread: (botId: string, itemsChatId: string) => void
  /** The 再試行 button: clears the failure and reads again. */
  retry: () => void
  /** Pull to refresh: a retry that shows the pull's spinner. */
  refresh: () => void
}

type PodBotsState = Omit<
  PodBotsRead,
  'reload' | 'retry' | 'refresh' | 'refreshBots' | 'forgetThread'
> & {
  facade: PodChatFacade
}

/** Which read of each bot's chats is on screen, so an older read never paints over a newer one:
 *  every read (the whole list's, or one bot's) takes the next number when it starts. */
type PodBotFreshness = {
  seq: number
  /** The number of the read each bot shows now. */
  shown: Map<string, number>
  /** One bot's read out now, and whether another notice came in meanwhile. */
  reading: Map<string, { again: boolean }>
  /** Stops every one-bot read once the list leaves the screen or the host changes. */
  stop: AbortController
}

/** What a bot's chat tree says on the list, kept from a newer read of that bot. */
function withTreeOf(listed: PodBot, newer: PodBot): PodBot {
  return {
    ...listed,
    chatIds: newer.chatIds,
    chatCount: newer.chatCount,
    working: newer.working,
    workerChats: newer.workerChats,
    runningWorkerCount: newer.runningWorkerCount,
    unsettledWorkerCount: newer.unsettledWorkerCount,
    runningWorkerTitle: newer.runningWorkerTitle,
    preview: newer.preview,
    lastActiveAt: newer.lastActiveAt
  }
}

function initialBots(facade: PodChatFacade): PodBotsState {
  return {
    facade,
    pictureRetry: 0,
    bots: [],
    loaded: false,
    loading: true,
    refreshing: false,
    error: null
  }
}

function withoutDeletedChats(bots: PodBot[], goneByBot: ReadonlyMap<string, ReadonlySet<string>>) {
  return bots.map((bot) => podBotWithoutChats(bot, goneByBot.get(bot.id)))
}

export function usePodBots(facade: PodChatFacade): PodBotsRead {
  const [stored, setState] = useState(() => initialBots(facade))
  const state = stored.facade === facade ? stored : initialBots(facade)
  const target = usePodReadTarget(facade, null)
  const goneByBot = useMemo(
    () => recomputeOn([target], () => new Map<string, Set<string>>()),
    [target]
  )
  const fresh = useMemo(
    () =>
      recomputeOn([target], (): PodBotFreshness => ({
        seq: 0,
        shown: new Map(),
        reading: new Map(),
        stop: new AbortController()
      })),
    [target]
  )
  useEffect(() => () => fresh.stop.abort(), [fresh])
  const readBots = useCallback(
    function read(how: 'quiet' | 'retry' | 'pull' | 'renew' | 'invalidate') {
      if (!target.active || (how === 'quiet' && deferPodReload(target))) {
        return
      }
      const { mine, signal } = beginPodRead(target)
      const listSeq = ++fresh.seq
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
              setState((previous) => {
                // A bot read on its own after this list read began keeps what that read found.
                const merged = bots.map((bot) => {
                  const newer =
                    (fresh.shown.get(bot.id) ?? -1) > listSeq
                      ? previous.bots.find((each) => each.id === bot.id)
                      : undefined
                  if (!newer) {
                    fresh.shown.set(bot.id, listSeq)
                  }
                  return newer ? withTreeOf(bot, newer) : bot
                })
                return {
                  facade,
                  pictureRetry:
                    previous.pictureRetry + (how === 'quiet' || how === 'invalidate' ? 0 : 1),
                  bots: withoutDeletedChats(merged, goneByBot),
                  loaded: true,
                  loading: false,
                  refreshing: false,
                  error: null
                }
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
    [facade, target, goneByBot, fresh]
  )
  const reload = useCallback(() => readBots('quiet'), [readBots])
  const known = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    known.current = new Set(state.bots.map((bot) => bot.id))
  }, [state.bots])
  const refreshBots = useCallback(
    function refreshOne(botIds: readonly string[]) {
      if (!target.active || fresh.stop.signal.aborted) {
        return
      }
      if (botIds.some((id) => !known.current.has(id))) {
        // A bot this list doesn't have (one just made): only the whole list brings it in.
        readBots('quiet')
      }
      for (const botId of botIds) {
        if (!known.current.has(botId)) {
          continue
        }
        const out = fresh.reading.get(botId)
        if (out) {
          // One read of a bot at a time; a notice meanwhile reads it once more after.
          out.again = true
          continue
        }
        const mine = { again: false }
        fresh.reading.set(botId, mine)
        const seq = ++fresh.seq
        void facade
          .listThreads(botId, fresh.stop.signal)
          .then((threads) => {
            if (
              !target.active ||
              fresh.stop.signal.aborted ||
              (fresh.shown.get(botId) ?? -1) > seq
            ) {
              return
            }
            fresh.shown.set(botId, seq)
            setState((previous) =>
              previous.facade !== facade
                ? previous
                : {
                    ...previous,
                    bots: previous.bots.map((bot) =>
                      bot.id === botId
                        ? podBotWithoutChats(
                            podBotWithThreads(bot, threads, true),
                            goneByBot.get(botId)
                          )
                        : bot
                    )
                  }
            )
          })
          // A failed read keeps what the list showed; the next notice or the fallback reads again.
          .catch(() => {})
          .then(() => {
            if (fresh.reading.get(botId) === mine) {
              fresh.reading.delete(botId)
            }
            if (mine.again) {
              refreshOne([botId])
            }
          })
      }
    },
    [facade, target, fresh, goneByBot, readBots]
  )
  const retry = useCallback(() => readBots('retry'), [readBots])
  const refresh = useCallback(() => readBots('pull'), [readBots])
  const renew = useCallback(() => readBots('renew'), [readBots])
  useEffect(() => {
    reload()
  }, [reload])
  usePodLinkRenewal(facade, renew)
  const forgetThread = (botId: string, itemsChatId: string) => {
    if (!target.active) {
      return
    }
    const gone = new Set(goneByBot.get(botId)).add(itemsChatId)
    goneByBot.set(botId, gone)
    setState((previous) => ({ ...previous, bots: withoutDeletedChats(previous.bots, goneByBot) }))
    readBots('invalidate')
  }
  return { ...state, reload, refreshBots, retry, refresh, forgetThread }
}
