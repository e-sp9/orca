// Keeps the list and the open bot's chats current while nothing is said in the chat on screen: a
// worker starting, waiting or settling after its bot's turn ended, a reply in another chat. The
// host's notices name the bots to read again; a burst is read once, a second apart at most
// (createPodRefreshThrottle). Where no notice comes (the stream not up yet, notices lost on the way)
// the screen reads on its own every POD_LIVE_FALLBACK_MS while it is in front and connected: the open
// bot and the bots with workers out, or the whole list while the stream is down. Coming back to the
// foreground, or a stream back after a gap, reads everything once.
import { useEffect, useEffectEvent, useRef } from 'react'
import { AppState } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import { createPodRefreshThrottle, type PodRefreshTargets } from '../core/pod-refresh-throttle'

/** The least time between two reads a run of notices makes. */
export const POD_LIVE_GAP_MS = 1_000
/** How often a screen in front reads on its own, for what no notice told it. */
export const POD_LIVE_FALLBACK_MS = 15_000

export type PodLiveRefreshInput = {
  facade: PodChatFacade
  connected: boolean
  selectedBotId: string | null
  /** The list: its bots with a worker out are read on the fallback even while notices come, so a
   *  worker that settles is never left showing. */
  bots: readonly Pick<PodBot, 'id' | 'unsettledWorkerCount'>[]
  /** The whole list and the open bot's chats. */
  readAll: () => void
  /** Just these bots on the list (never the open one: its chats are read by `readSelected`). */
  readBots: (botIds: readonly string[]) => void
  /** The open bot's chats: its tabs, its history and its counts on the list. */
  readSelected: () => void
}

export function usePodLiveRefresh(input: PodLiveRefreshInput): void {
  const { facade, connected } = input
  const streamReady = useRef(false)

  const read = useEffectEvent((targets: PodRefreshTargets) => {
    if (targets === null) {
      input.readAll()
      return
    }
    const selected = input.selectedBotId
    if (selected !== null && targets.has(selected)) {
      input.readSelected()
    }
    const others = [...targets].filter((id) => id !== selected)
    if (others.length > 0) {
      input.readBots(others)
    }
  })

  const fallback = useEffectEvent(() => {
    if (AppState.currentState !== 'active') {
      return
    }
    if (!facade.subscribeBotChanges || !streamReady.current) {
      input.readAll()
      return
    }
    const watched = input.bots.filter((bot) => (bot.unsettledWorkerCount ?? 0) > 0)
    read(
      new Set([
        ...(input.selectedBotId ? [input.selectedBotId] : []),
        ...watched.map((bot) => bot.id)
      ])
    )
  })

  useEffect(() => {
    const throttle = createPodRefreshThrottle({
      gapMs: POD_LIVE_GAP_MS,
      now: Date.now,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (timer) => clearTimeout(timer),
      read: (targets) => read(targets)
    })
    streamReady.current = false
    const unsubscribe = facade.subscribeBotChanges?.((notice) => {
      if (notice.kind === 'lost') {
        streamReady.current = false
        return
      }
      if (notice.kind === 'ready') {
        streamReady.current = true
        // Changes in the gap sent no notice: read everything once.
        if (notice.replayed) {
          throttle.notify(null)
        }
        return
      }
      // In the background the foreground's read covers it.
      if (AppState.currentState === 'active') {
        throttle.notify(notice.botIds)
      }
    })
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        throttle.notify(null)
      }
    })
    return () => {
      throttle.stop()
      unsubscribe?.()
      foreground.remove()
    }
  }, [facade])

  useEffect(() => {
    // The demo host changes only when the person acts, and a lost link has nothing to read.
    if (!connected || facade.source === 'mock') {
      return
    }
    const timer = setInterval(() => fallback(), POD_LIVE_FALLBACK_MS)
    return () => clearInterval(timer)
  }, [facade, connected])
}
