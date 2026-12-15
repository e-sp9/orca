import { startPodKeepAlive } from './pod-keepalive'
import { notifyJa } from '../locales/pod-notify-ja'
import { Linking, Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import {
  ensureNotificationPermissions,
  getNotificationPermissionState
} from '../../notifications/delivery-policy/notification-permissions'
import { podAlertData, type PodAlertPresenter, type PodAlertTarget } from '../core/pod-notify-model'
import { podAlreadyViewing } from '../core/pod-notify-target'

const presenting = new Set<Promise<string>>()
let channels: Promise<void> | undefined
async function prepareChannels() {
  if (Platform.OS !== 'android') {
    return
  }
  const importance = Notifications.AndroidImportance.HIGH
  await Notifications.setNotificationChannelAsync('sabo-replies', {
    name: notifyJa.replies,
    importance
  })
  await Notifications.setNotificationChannelAsync('sabo-needs-you', {
    name: notifyJa.questions,
    importance
  })
}
function ensureChannels() {
  channels ??= prepareChannels().catch((error) => {
    channels = undefined
    throw error
  })
  return channels
}

export const podNotifyPresenter: PodAlertPresenter = {
  startKeepAlive: startPodKeepAlive,
  async checkPermission() {
    return (await getNotificationPermissionState()).granted
  },
  async requestPermission() {
    await ensureChannels()
    return ensureNotificationPermissions()
  },
  openSettings: () => Linking.openSettings(),
  async show({ identifier, data, title, body }) {
    const { kind } = data.sabo
    const channelId = kind === 'item' || kind === 'blocked' ? 'sabo-needs-you' : 'sabo-replies'
    const delivery = ensureChannels().then(() =>
      Notifications.scheduleNotificationAsync({
        identifier,
        content: { title, body, data, sound: 'default' },
        trigger: Platform.OS === 'android' ? { channelId } : null
      })
    )
    presenting.add(delivery)
    try {
      await delivery
    } finally {
      presenting.delete(delivery)
    }
  },
  dismiss: (identifier) => Notifications.dismissNotificationAsync(identifier),
  async clearAll() {
    await Promise.allSettled(presenting)
    const shown = await Notifications.getPresentedNotificationsAsync()
    await Promise.all(
      shown
        .filter(({ request }) => request.identifier.startsWith('sabo:'))
        .map(({ request }) => Notifications.dismissNotificationAsync(request.identifier))
    )
  },
  async clearView(view) {
    const shown = await Notifications.getPresentedNotificationsAsync()
    for (const { request } of shown) {
      const parsed = podAlertData.safeParse(request.content.data)
      if (parsed.success && podAlreadyViewing(parsed.data.sabo, view)) {
        await Notifications.dismissNotificationAsync(request.identifier)
      }
    }
  }
}

let pending: PodAlertTarget | null = null
let last: string | undefined
let listening = false
let listener: ((target: PodAlertTarget) => void) | undefined

function receive(response: Notifications.NotificationResponse | null) {
  if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
    return
  }
  const { date, request } = response.notification
  const parsed = podAlertData.safeParse(request.content.data)
  if (!parsed.success || !request.identifier.startsWith(`sabo:${parsed.data.sabo.hostId}:`)) {
    return
  }
  const key = JSON.stringify([request.identifier, date])
  if (key === last) {
    return
  }
  last = key
  if (listener) {
    listener(parsed.data.sabo)
  } else {
    pending = parsed.data.sabo
  }
}

// The root layout clears the last response, so keep Sabo's copy until its route mounts.
export function capturePodAlert() {
  if (listening) {
    return
  }
  listening = true
  Notifications.addNotificationResponseReceivedListener(receive)
  try {
    receive(Notifications.getLastNotificationResponse())
  } catch {
    // Older native shells can still deliver taps through the live listener.
  }
}

export function listenPodAlert(onTap: (target: PodAlertTarget) => void) {
  capturePodAlert()
  listener = onTap
  if (pending) {
    onTap(pending)
    pending = null
  }
  return () => {
    if (listener === onTap) {
      listener = undefined
    }
  }
}
