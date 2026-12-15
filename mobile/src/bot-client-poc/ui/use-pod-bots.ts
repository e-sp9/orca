// The bot list over the facade: the whole list's read (each bot's chats with it), and a read of
// just the bots a host notice named. Each bot shows the newest read of its chats, whichever read
// that was, so a slow whole-list read never paints over a bot read after it began; a chat deleted
// here leaves every count at once.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { recomputeOn } from '../../hooks/recompute-on'
import { podBotWithThreads, podBotWithoutChats } from '../core/pod-bot-activity'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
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
  reloadLive: (selectedBotId: string | null, canRead?: () => boolean) => void
  readThreads: PodChatFacade['listThreads']
  threadsByBot: ReadonlyMap<string, PodTreeRead>
  /** Reads just these bots' chats again (what a host notice named): their counts, replies and
   *  workers. A bot the list doesn't have yet reads the whole list. */
  refreshBots: (botIds: readonly string[], canRead?: () => boolean) => void
  forgetThread: (botId: string, itemsChatId: string) => void
  /** The 再試行 button: clears the failure and reads again. */
  retry: () => void
  /** Pull to refresh: a retry that shows the pull's spinner. */
  refresh: () => void
}

type PodBotsState = Omit<
  PodBotsRead,
  'reload' | 'reloadLive' | 'readThreads' | 'retry' | 'refresh' | 'refreshBots' | 'forgetThread'
> & {
  facade: PodChatFacade
}

type PodTreeRead = { seq: number; threads?: readonly PodThread[] }

/** Each read takes the next number when it starts. */
type PodBotFreshness = {
  seq: number
  /** One bot's read out now, and whether another notice came in meanwhile. */
  reading: Map<string, { again?: () => void }>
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
    lastActiveAt: Math.max(listed.lastActiveAt ?? 0, newer.lastActiveAt ?? 0) || null
  }
}

function initialBots(facade: PodChatFacade): PodBotsState {
  return {
    facade,
    pictureRetry: 0,
    bots: [],
    threadsByBot: new Map(),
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
        reading: new Map(),
        stop: new AbortController()
      })),
    [target]
  )
  useEffect(() => () => fresh.stop.abort(), [fresh])
  const readBots = useCallback(
    function read(
      how: 'quiet' | 'retry' | 'pull' | 'renew' | 'invalidate',
      skipTreeBotId?: string,
      canRead?: () => boolean
    ) {
      if (
        !target.active ||
        canRead?.() === false ||
        (how === 'quiet' && deferPodReload(target, () => read(how, skipTreeBotId, canRead)))
      ) {
        return
      }
      if ((how === 'pull' || how === 'retry') && facade.getHost().state !== 'connected') {
        facade.reconnect?.()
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
      const trees = new Map<string, readonly PodThread[]>()
      void facade
        .listBots(signal, {
          skipTreeBotId,
          canRead,
          onTree: (id, threads) => trees.set(id, threads)
        })
        .then(
          (bots) => {
            if (target.request === mine) {
              setState((previous) => {
                const previousById = new Map(previous.bots.map((bot) => [bot.id, bot]))
                const threadsByBot = new Map<string, PodTreeRead>()
                const merged = bots.map((bot) => {
                  const earlier = previousById.get(bot.id)
                  const shown = previous.threadsByBot.get(bot.id)
                  // A skipped or failed tree leaves the last valid chat data in place.
                  if (!bot.chatIds || (shown && shown.seq > listSeq)) {
                    if (shown) {
                      threadsByBot.set(bot.id, shown)
                    }
                    return earlier ? withTreeOf(bot, earlier) : bot
                  }
                  threadsByBot.set(bot.id, { seq: listSeq, threads: trees.get(bot.id) })
                  return bot
                })
                return {
                  facade,
                  threadsByBot,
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
          finishPodRead(target, mine)
        })
    },
    [facade, target, goneByBot, fresh]
  )
  const reload = useCallback(() => readBots('quiet'), [readBots])
  const reloadLive = useCallback(
    (selectedBotId: string | null, canRead?: () => boolean) =>
      readBots('quiet', selectedBotId ?? undefined, canRead),
    [readBots]
  )
  const readThreads = useCallback(
    async (botId: string, signal?: AbortSignal) => {
      const seq = ++fresh.seq
      const threads = await facade.listThreads(botId, signal)
      if (target.active && !signal?.aborted) {
        setState((previous) => {
          if (previous.facade !== facade || (previous.threadsByBot.get(botId)?.seq ?? -1) > seq) {
            return previous
          }
          return {
            ...previous,
            threadsByBot: new Map(previous.threadsByBot).set(botId, { seq, threads }),
            bots: previous.bots.map((bot) =>
              bot.id === botId
                ? podBotWithoutChats(podBotWithThreads(bot, threads, true), goneByBot.get(botId))
                : bot
            )
          }
        })
      }
      return threads
    },
    [facade, target, fresh, goneByBot]
  )
  const known = useRef<ReadonlySet<string>>(new Set())
  useLayoutEffect(() => {
    known.current = new Set(state.bots.map((bot) => bot.id))
  }, [state.bots])
  const refreshBots = useCallback(
    function refresh(botIds: readonly string[], canRead?: () => boolean) {
      if (!target.active || fresh.stop.signal.aborted || canRead?.() === false) {
        return
      }
      if (botIds.some((id) => !known.current.has(id))) {
        readBots('quiet', undefined, canRead)
      }
      for (const botId of botIds) {
        if (!known.current.has(botId)) {
          continue
        }
        const out = fresh.reading.get(botId)
        if (out) {
          out.again = () => refresh([botId], canRead)
          continue
        }
        const mine: { again?: () => void } = {}
        fresh.reading.set(botId, mine)
        void readThreads(botId, fresh.stop.signal)
          .catch(() => {})
          .finally(() => {
            fresh.reading.delete(botId)
            mine.again?.()
          })
      }
    },
    [fresh, target, readBots, readThreads]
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
  return { ...state, reload, reloadLive, readThreads, refreshBots, retry, refresh, forgetThread }
}
