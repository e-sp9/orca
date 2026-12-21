import type { PodChatFacade } from './pod-chat-facade'
import { podNotifyBackoff } from './pod-notify-backoff'
import type {
  PodAlertFrame,
  PodAlertPresenter,
  PodAlertSource,
  PodSubscription,
  PodWatermark
} from './pod-notify-model'
import type { PodNotifySettings } from './pod-notify-settings'
import { startPodAlerts } from './pod-notify-stream'
import type { PodNotifyBot } from './pod-notify-target'
import type { PodStore } from './pod-stored'

export function subscribePodHost(
  facade: PodChatFacade,
  alerts: PodAlertSource,
  store: PodStore<PodWatermark>,
  presenter: PodAlertPresenter,
  current: () => PodNotifySettings,
  status: (value: PodSubscription) => void
) {
  const { hostId } = facade.getHost()
  const abort = new AbortController()
  const retry = podNotifyBackoff()
  let bots: readonly PodNotifyBot[] | undefined
  let waiting: PodAlertFrame[] = []
  let loading = false
  let dirty = false
  let receive: (frame: PodAlertFrame) => void
  // Subscribe before listing so a first live event cannot become silent baseline history.
  const stream = startPodAlerts(
    {
      missed: (since, signal) => alerts.missed(since, signal),
      subscribe(listener) {
        receive = listener
        return alerts.subscribe((frame) => {
          if (bots) {
            listener(frame)
          } else {
            waiting.push(frame)
          }
        }, status)
      }
    },
    store,
    presenter,
    () => ({ settings: current(), hostId, bots: bots ?? [] })
  )

  async function refresh() {
    if (loading || retry.pending()) {
      dirty = true
      return
    }
    dirty = false
    loading = true
    try {
      // The notification index needs workspace IDs only, never each bot's chat tree.
      const next = await facade.listBots(abort.signal, { canRead: () => false })
      if (abort.signal.aborted) {
        return
      }
      retry.reset()
      bots = next
      waiting.forEach(receive)
      waiting = []
    } catch {
      if (!abort.signal.aborted) {
        retry.schedule(() => void refresh())
      }
    } finally {
      loading = false
    }
    if (dirty && !abort.signal.aborted) {
      void refresh()
    }
  }
  const unwatch = facade.subscribeBotChanges?.((notice) => {
    if (notice.kind === 'changed' || (notice.kind === 'ready' && notice.replayed)) {
      void refresh()
    }
  }, 'catalog')
  void refresh()

  return {
    resume: stream.resume,
    close() {
      abort.abort()
      retry.cancel()
      unwatch?.()
      waiting = []
      return stream.close()
    }
  }
}
