import type {
  PodAlertEvent,
  PodAlertPresenter,
  PodAlertSource,
  PodWatermark
} from './pod-notify-model'
import { podAlertFor, podAlertId, podCatchup, type PodAlertContext } from './pod-notify-policy'
import type { PodStore } from './pod-stored'

export function startPodAlerts(
  source: PodAlertSource,
  store: PodStore<PodWatermark>,
  presenter: PodAlertPresenter,
  current: () => PodAlertContext
) {
  const stop = new AbortController()
  let mark: PodWatermark | null | undefined
  let since: PodWatermark | null = null
  const concurrent = new Map<string, number>()
  let epoch: string | undefined
  let sync: AbortController | undefined
  let pending: PodAlertEvent[] = []
  let ordered = Promise.resolve()
  const enqueue = (run: () => Promise<void>) => {
    ordered = ordered
      .then(async () => {
        if (!stop.signal.aborted) {
          await run()
        }
      })
      .catch(() => {})
  }
  function deliver(event: PodAlertEvent) {
    enqueue(async () => {
      const context = current()
      if (event.type === 'dismiss') {
        await presenter.dismiss(podAlertId(context.hostId, event))
      } else {
        const alert = podAlertFor(event, context)
        if (alert) {
          await presenter.show(alert)
        }
      }
    })
  }
  function save(next: PodWatermark) {
    mark = next
    enqueue(() => store.save(next))
  }
  function live(event: PodAlertEvent) {
    if (
      event.notificationEpoch !== epoch ||
      (mark?.epoch === epoch && event.notificationSeq <= mark.seq)
    ) {
      return
    }
    if (sync) {
      concurrent.set(podAlertId(current().hostId, event), event.notificationSeq)
    }
    deliver(event)
    save({ epoch: event.notificationEpoch, seq: event.notificationSeq })
  }

  async function catchUp(activeEpoch: string) {
    const restarting = sync !== undefined && mark !== undefined
    sync?.abort()
    const read = new AbortController()
    sync = read
    if (mark === undefined) {
      const stored = await store.load().catch(() => null)
      if (read.signal.aborted) {
        return
      }
      mark = stored
    }
    if (!restarting) {
      since = mark
    }
    // Live events only wait for local storage, never for a network round trip.
    pending.forEach(live)
    pending = []
    // ready has no high-water sequence. Seed it silently, excluding concurrent live frames.
    const page = await source
      .missed(since ?? { epoch: activeEpoch, seq: 0 }, read.signal)
      .catch(() => null)
    if (read.signal.aborted) {
      return
    }
    if (page && page.epoch === activeEpoch) {
      const context = current()
      const history = page.notifications.filter(
        (event) => event.notificationSeq > (concurrent.get(podAlertId(context.hostId, event)) ?? 0)
      )
      const batch = podCatchup(history, since, activeEpoch, context, Date.now())
      for (const id of batch.dismiss) {
        enqueue(() => presenter.dismiss(id))
      }
      batch.alerts.forEach(deliver)
      if (mark?.epoch !== activeEpoch || batch.mark.seq > mark.seq) {
        save(batch.mark)
      }
    }
    concurrent.clear()
    sync = undefined
  }

  const unsubscribe = source.subscribe((frame) => {
    if (stop.signal.aborted) {
      return
    }
    if (frame.type === 'ready') {
      if (epoch !== frame.epoch) {
        pending = []
        concurrent.clear()
        sync?.abort()
        sync = undefined
      }
      epoch = frame.epoch
      void catchUp(epoch)
    } else if (frame.notificationEpoch === epoch) {
      if (mark === undefined) {
        pending.push(frame)
      } else {
        live(frame)
      }
    }
  })
  return {
    resume() {
      if (epoch && !sync) {
        void catchUp(epoch)
      }
    },
    close() {
      stop.abort()
      sync?.abort()
      unsubscribe()
    }
  }
}
