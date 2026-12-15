import { healthJa } from '../locales/pod-health-ja'

export type PodHealthResult =
  | 'sent'
  | 'nothing_new'
  | 'waiting'
  | 'no_url'
  | 'no_permission'
  | 'background_denied'
  | 'unavailable'
  | 'read_failed'
  | 'network'
  | 'server_error'
  | 'rejected'
  | 'failed'
  | 'no_record'
  | 'reset'

export type PodHealthStatus = {
  availability: 'available' | 'install' | 'unavailable'
  enabled: boolean
  permissions: {
    weight: boolean
    bodyFat: boolean
    background: boolean
    backgroundSupported: boolean
  }
  webhook: { host: string } | null
  blocked: boolean
  lastRunAt: number | null
  lastResult: PodHealthResult | null
  lastSentAt: number | null
  lastSentCount: number
}
export type PodHealthSync = {
  getStatus(): Promise<PodHealthStatus>
  enable(): Promise<PodHealthStatus>
  disable(): Promise<PodHealthStatus>
  requestBackgroundAccess(): Promise<PodHealthStatus>
  saveWebhookUrl(url: string): Promise<PodHealthStatus>
  pasteWebhookUrl(): Promise<PodHealthStatus>
  clearWebhookUrl(): Promise<PodHealthStatus>
  syncIfDue(): Promise<PodHealthStatus>
  syncNow(): Promise<PodHealthStatus>
  sendTest(): Promise<PodHealthStatus>
  openHealthConnectSettings(): Promise<PodHealthStatus>
}

function sentTime(at: number) {
  const date = new Date(at)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`
}

export function podHealthNote(status: PodHealthStatus) {
  const { availability, enabled, permissions, webhook, lastResult, lastSentAt, lastSentCount } =
    status
  const { results } = healthJa
  if (lastResult === 'reset') {
    return results.reset
  }
  if (availability === 'unavailable') {
    return results.unavailable
  }
  if (availability === 'install') {
    return null
  }
  if (!permissions.weight && (enabled || lastResult === 'no_permission')) {
    return results.no_permission
  }
  if (!enabled) {
    return webhook ? healthJa.offSaved : healthJa.off
  }
  if (!webhook) {
    return results.no_url
  }
  if (status.blocked) {
    return lastResult === 'failed' ? results.failed : results.rejected
  }
  if (lastResult === 'sent') {
    return lastSentAt == null ? null : healthJa.sent(sentTime(lastSentAt), lastSentCount)
  }
  if (!lastResult || lastResult === 'background_denied' || lastResult === 'no_permission') {
    return null
  }
  if (lastResult === 'waiting' && !permissions.background) {
    return healthJa.waitingForeground
  }
  if (lastSentAt != null && ['nothing_new', 'network', 'server_error'].includes(lastResult)) {
    return healthJa.withSentTime(results[lastResult], sentTime(lastSentAt))
  }
  return results[lastResult]
}
