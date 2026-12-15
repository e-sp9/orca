import { podNotifyBackoff } from './pod-notify-backoff'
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
  const retry = podNotifyBackoff()
  let mark: PodWatermark | null | undefined
  let liveSeq: number | undefined
  const concurrent = new Map<string, number>()
  let epoch: string | undefined
  let sync: AbortController | undefined
  let pending: PodAlertEvent[] = []
  let ordered = Promise.resolve()
  let skipped = false
  const enqueue = (run: () => Promise<void>) => {
    ordered = ordered
      .then(async () => {
        if (stop.signal.aborted) {
          skipped = true
          return
        }
        await run()
      })
      .catch(() => {})
  }
  function save(next: PodWatermark) {
    mark = next
    // Flush completed deliveries after close, without advancing past a cancelled delivery.
    ordered = ordered.then(() => (skipped ? undefined : store.save(next))).catch(() => {})
  }

  async function deliver(event: PodAlertEvent) {
    const context = current()
    if (event.type === 'dismiss') {
      await presenter.dismiss(podAlertId(context.hostId, event))
    } else {
      const alert = podAlertFor(event, context)
      if (alert) {
        await presenter.show(alert)
      }
    }
  }

  function live(event: PodAlertEvent) {
    if (
      event.notificationEpoch !== epoch ||
      event.notificationSeq <= (liveSeq ?? 0) ||
      (mark?.epoch === epoch && event.notificationSeq <= mark.seq)
    ) {
      return
    }
    enqueue(() => deliver(event))
    if (liveSeq !== undefined) {
      // Keep the durable cursor before the gap until a replay succeeds, even across retries.
      liveSeq = event.notificationSeq
      const id = podAlertId(current().hostId, event)
      concurrent.delete(id)
      concurrent.set(id, liveSeq)
      // The desktop replay buffer retains at most 256 events, even during a prolonged outage.
      if (concurrent.size > 256) {
        const oldest = concurrent.keys().next()
        if (!oldest.done) {
          concurrent.delete(oldest.value)
        }
      }
      return
    }
    save({ epoch: event.notificationEpoch, seq: event.notificationSeq })
  }

  async function catchUp(activeEpoch: string) {
    retry.cancel()
    sync?.abort()
    const read = new AbortController()
    sync = read
    liveSeq ??= 0
    if (mark === undefined) {
      const stored = await store.load().catch(() => null)
      if (read.signal.aborted) {
        return
      }
      mark = stored
    }
    const since = mark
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
      for (const event of batch.alerts) {
        enqueue(() => deliver(event))
      }
      const next = { epoch: activeEpoch, seq: Math.max(batch.mark.seq, liveSeq) }
      if (mark?.epoch !== activeEpoch || next.seq > mark.seq) {
        save(next)
      }
      concurrent.clear()
      liveSeq = undefined
      retry.reset()
    } else {
      retry.schedule(() => void catchUp(activeEpoch))
    }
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
        liveSeq = undefined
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
      if (!stop.signal.aborted && epoch && !sync) {
        void catchUp(epoch)
      }
    },
    close() {
      stop.abort()
      sync?.abort()
      retry.cancel()
      unsubscribe()
      return ordered
    }
  }
}
