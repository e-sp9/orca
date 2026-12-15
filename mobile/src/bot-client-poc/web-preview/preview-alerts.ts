import type { PodAlert, PodAlertTarget, PodAlertPresenter } from '../core/pod-notify-model'
import { podAlreadyViewing } from '../core/pod-notify-target'

export function previewAlerts(
  params: URLSearchParams,
  open: (target: PodAlertTarget) => void
): PodAlertPresenter | undefined {
  if (params.get('demo') !== '1') {
    return undefined
  }
  const shown = new Map<string, PodAlert>()
  Object.assign(window, {
    podAlerts: {
      shown,
      tap(identifier: string) {
        const alert = shown.get(identifier)
        if (alert) {
          shown.delete(identifier)
          open(alert.data.sabo)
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
    async show(alert) {
      shown.set(alert.identifier, alert)
    },
    async dismiss(id) {
      shown.delete(id)
    },
    async clearView(view) {
      for (const [id, alert] of shown) {
        if (podAlreadyViewing(alert.data.sabo, view)) {
          shown.delete(id)
        }
      }
    }
  }
}
