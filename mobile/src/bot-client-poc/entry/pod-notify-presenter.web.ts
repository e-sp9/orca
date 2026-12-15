import type { PodAlertPresenter, PodAlertTarget } from '../core/pod-notify-model'

export const podNotifyPresenter: PodAlertPresenter = {
  requestPermission: async () => false,
  openSettings: async () => {},
  show: async () => {},
  dismiss: async () => {},
  clearView: async () => {}
}
export function capturePodAlert() {}
export function listenPodAlert(_onTap: (target: PodAlertTarget) => void) {
  return () => {}
}
