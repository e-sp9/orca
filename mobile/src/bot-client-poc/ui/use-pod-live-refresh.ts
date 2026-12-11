import { useEffect, useEffectEvent } from 'react'
import { AppState } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { createPodRefreshThrottle, type PodRefreshTargets } from '../core/pod-refresh-throttle'

/** The least time between two reads a run of notices makes. */
export const POD_LIVE_GAP_MS = 1_000
/** How often a screen in front reads on its own, for what no notice told it. */
export const POD_LIVE_FALLBACK_MS = 15_000

export type PodLiveRefreshInput = {
  facade: PodChatFacade
  connected: boolean
  selectedBotId: string | null
  /** The whole list and the open bot's chats. */
  readAll: (canRead: () => boolean) => void
  /** Just these bots on the list (never the open one: its chats are read by `readSelected`). */
  readBots: (botIds: readonly string[], canRead: () => boolean) => void
  /** The open bot's chats: its tabs, its history and its counts on the list. */
  readSelected: (canRead: () => boolean) => void
}

export function usePodLiveRefresh(input: PodLiveRefreshInput): void {
  const { facade, connected } = input
  const stillOnline = () =>
    AppState.currentState === 'active' && facade.getHost().state === 'connected'
  const canRead = useEffectEvent(() => input.connected && stillOnline())

  const read = useEffectEvent((targets: PodRefreshTargets) => {
    if (!canRead()) {
      return
    }
    if (targets === null) {
      input.readAll(stillOnline)
      return
    }
    const selected = input.selectedBotId
    if (selected !== null && targets.has(selected)) {
      input.readSelected(stillOnline)
    }
    const others = [...targets].filter((id) => id !== selected)
    if (others.length > 0) {
      input.readBots(others, stillOnline)
    }
  })

  useEffect(() => {
    const throttle = createPodRefreshThrottle({
      gapMs: POD_LIVE_GAP_MS,
      now: Date.now,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (timer) => clearTimeout(timer),
      read: (targets) => read(targets)
    })
    const unsubscribe = facade.subscribeBotChanges?.((notice) => {
      if (!canRead()) {
        return
      }
      if (notice.kind === 'changed') {
        throttle.notify(notice.botIds)
      } else if (notice.kind === 'ready' && notice.replayed) {
        throttle.notify(null)
      }
    })
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active' && canRead()) {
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
    const timer = setInterval(() => read(null), POD_LIVE_FALLBACK_MS)
    return () => clearInterval(timer)
  }, [facade, connected])
}
