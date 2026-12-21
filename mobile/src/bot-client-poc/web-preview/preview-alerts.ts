import { chatJa } from '../locales/pod-chat-ja'
import { notifyJa } from '../locales/pod-notify-ja'
import type { PodAlert, PodAlertTarget, PodAlertPresenter } from '../core/pod-notify-model'
import { podAlreadyViewing } from '../core/pod-notify-target'

export function previewAlerts(
  params: URLSearchParams,
  open: (target: PodAlertTarget) => void
): PodAlertPresenter | undefined {
  if (params.get('demo') !== '1') {
    return undefined
  }
  const shown = new Map<string, PodAlert | { title: string; body: string; data: null }>()
  Object.assign(window, {
    podAlerts: {
      shown,
      tap(identifier: string) {
        const alert = shown.get(identifier)
        if (alert) {
          shown.delete(identifier)
          if (alert.data) {
            open(alert.data.sabo)
          }
        }
      }
    }
  })
  return {
    async clearAll() {
      shown.clear()
    },
    checkPermission: async () => params.get('permission') !== 'denied',
    requestPermission: async () => params.get('permission') !== 'denied',
    openSettings: async () => {},
    async showTest() {
      shown.set('sabo:test', { title: chatJa.brand, body: notifyJa.testBody, data: null })
      return 'sent'
    },
    async show(alert) {
      shown.set(alert.identifier, alert)
    },
    async dismiss(id) {
      shown.delete(id)
    },
    async clearView(view) {
      for (const [id, alert] of shown) {
        if (alert.data && podAlreadyViewing(alert.data.sabo, view)) {
          shown.delete(id)
        }
      }
    }
  }
}
