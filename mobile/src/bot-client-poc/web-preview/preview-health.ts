import type { PodHealthStatus, PodHealthSync } from '../core/pod-health-model'

export function previewHealth(mode: string | null): PodHealthSync | undefined {
  if (!mode) {
    return undefined
  }
  const result = (['nothing_new', 'network', 'server_error', 'rejected', 'reset'] as const).find(
    (key) => mode === key
  )
  const enabled =
    ['on', 'unset', 'background', 'foreground', 'denied'].includes(mode) ||
    (!!result && mode !== 'reset')
  const status: PodHealthStatus = {
    enabled,
    availability: mode === 'install' || mode === 'unavailable' ? mode : 'available',
    permissions: {
      weight: enabled && mode !== 'denied',
      bodyFat: enabled && mode !== 'denied',
      background: enabled && mode !== 'background' && mode !== 'foreground',
      backgroundSupported: mode !== 'foreground'
    },
    webhook:
      (enabled && mode !== 'unset') || mode === 'saved' ? { host: 'hooks.example.org' } : null,
    blocked: mode === 'rejected',
    lastResult: mode === 'on' ? 'sent' : (result ?? null),
    lastRunAt: null,
    lastSentAt: new Date(2026, 11, 15, 7, 31).getTime(),
    lastSentCount: 1
  }
  const current = async () => ({ ...status })
  const save = async () => {
    status.webhook = { host: 'hooks.example.org' }
    status.blocked = false
    status.lastResult = null
    return current()
  }
  return {
    getStatus: current,
    enable: async () => {
      status.enabled = true
      status.permissions = {
        weight: true,
        bodyFat: true,
        background: true,
        backgroundSupported: true
      }
      return current()
    },
    disable: async () => {
      status.enabled = false
      return current()
    },
    requestBackgroundAccess: async () => {
      status.permissions.background = true
      return current()
    },
    saveWebhookUrl: save,
    pasteWebhookUrl: save,
    clearWebhookUrl: async () => {
      status.webhook = null
      return current()
    },
    syncIfDue: current,
    syncNow: current,
    sendTest: current,
    openHealthConnectSettings: current
  }
}
