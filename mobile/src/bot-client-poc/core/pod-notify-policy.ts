import type { PodAlert, PodAlertEvent, PodAlertView, PodWatermark } from './pod-notify-model'
import type { PodNotifySettings } from './pod-notify-settings'
import { podAlertTarget, podAlreadyViewing, type PodNotifyBot } from './pod-notify-target'

export type PodAlertContext = {
  hostId: string
  settings: PodNotifySettings
  bots: readonly PodNotifyBot[]
  view: PodAlertView | null
}

export function podAlertId(hostId: string, event: PodAlertEvent): string {
  const id = event.notificationId ?? `${event.notificationEpoch}:${event.notificationSeq}`
  return `sabo:${hostId}:${id}`
}

export function podAlertFor(event: PodAlertEvent, context: PodAlertContext): PodAlert | null {
  const { hostId, settings, bots, view } = context
  if (
    event.type !== 'notification' ||
    !settings.enabled ||
    event.desktopAllowed === false ||
    (settings.awayOnly && event.desktopAway === false)
  ) {
    return null
  }
  const sabo = podAlertTarget(hostId, bots, event)
  if (!sabo || podAlreadyViewing(sabo, view)) {
    return null
  }
  const question = sabo.kind === 'item' || sabo.kind === 'blocked'
  if (!(question ? settings.questions : settings.replies)) {
    return null
  }
  return {
    identifier: podAlertId(hostId, event),
    title: event.title,
    body: event.body,
    data: { sabo }
  }
}

// Walk backwards so a later dismissal or replacement wins even beyond the display limit.
export function podCatchup(
  events: readonly PodAlertEvent[],
  since: PodWatermark | null,
  epoch: string,
  context: PodAlertContext,
  now: number
) {
  const same = since?.epoch === epoch
  const start = same ? since.seq : 0
  const ordered = events
    .filter((e) => e.notificationEpoch === epoch && e.notificationSeq > start)
    .sort((a, b) => b.notificationSeq - a.notificationSeq)
  const seen = new Set<string>()
  const alerts: PodAlertEvent[] = []
  const dismiss: string[] = []
  let last = 0
  for (const event of ordered) {
    if (event.notificationSeq === last) {
      continue
    }
    last = event.notificationSeq
    const id = podAlertId(context.hostId, event)
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    if (event.type === 'dismiss') {
      dismiss.push(id)
    } else if (
      since &&
      alerts.length < 3 &&
      (same || (event.emittedAt !== undefined && now - event.emittedAt <= 600_000)) &&
      podAlertFor(event, context)
    ) {
      alerts.unshift(event)
    }
  }
  return { mark: { epoch, seq: ordered[0]?.notificationSeq ?? start }, alerts, dismiss }
}
