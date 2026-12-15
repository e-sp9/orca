import { healthJa } from '../locales/pod-health-ja'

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
  lastResult: 'sent' | keyof typeof healthJa.results | null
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

export function podHealthNote(status: PodHealthStatus) {
  const { availability, enabled, permissions, webhook, lastResult, lastSentAt, lastSentCount } =
    status
  const { results } = healthJa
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
    return healthJa.off
  }
  if (!webhook) {
    return results.no_url
  }
  if (status.blocked) {
    return results.rejected
  }
  if (lastResult === 'sent' && lastSentAt) {
    const date = new Date(lastSentAt)
    const hh = String(date.getHours()).padStart(2, '0')
    const mm = String(date.getMinutes()).padStart(2, '0')
    return healthJa.sent(`${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`, lastSentCount)
  }
  if (
    !lastResult ||
    lastResult === 'sent' ||
    lastResult === 'background_denied' ||
    lastResult === 'no_permission'
  ) {
    return null
  }
  return results[lastResult]
}
