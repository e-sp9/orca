import { expect, it, vi } from 'vitest'
import { foregroundNotificationBehavior } from '../../notifications/foreground-delivery/push-receive'
import { capturePodAlert, listenPodAlert, podNotifyPresenter } from './pod-notify-presenter'

const native = vi.hoisted(() => ({
  addNotificationResponseReceivedListener: vi.fn(),
  getLastNotificationResponse: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  getNotificationChannelAsync: vi.fn(),
  scheduleNotificationAsync: vi.fn(),
  getPresentedNotificationsAsync: vi.fn(),
  dismissNotificationAsync: vi.fn(),
  DEFAULT_ACTION_IDENTIFIER: 'tap',
  AndroidImportance: { HIGH: 4, NONE: 0 }
}))
vi.mock('expo-notifications', () => native)
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('../../notifications/delivery-policy/notification-delivery-preferences', () => ({
  loadNotificationDeliveryPreferences: async () => ({ sound: false })
}))
vi.mock('../../storage/preferences', () => ({ loadPushNotificationsEnabled: async () => false }))
vi.mock('../../host-catalog/host-store', () => ({ loadHostCatalog: async () => [] }))
vi.mock('../../notifications/dismissal/push-dismissal-watermarks', () => ({}))
vi.mock('../../notifications/dismissal/push-tray-dismissal', () => ({}))

const sabo = { v: 1, kind: 'done', hostId: 'h', botId: 'b', chatId: 'c', itemUid: null } as const
const request = { identifier: 'sabo:h:1', content: { data: { sabo }, title: 'Bot', body: 'Hi' } }

it('retains a cold start until the route mounts and consumes each tap once, including replacements', () => {
  const response = { actionIdentifier: 'tap', notification: { date: 1, request } }
  native.getLastNotificationResponse.mockReturnValue(response)
  capturePodAlert()
  native.getLastNotificationResponse.mockReturnValue(null)
  const open = vi.fn()
  const stop = listenPodAlert(open)
  expect(open).toHaveBeenCalledWith(sabo)
  expect(native.addNotificationResponseReceivedListener).toHaveBeenCalledOnce()
  const [receive] = native.addNotificationResponseReceivedListener.mock.calls[0]
  receive(response)
  receive({ ...response, actionIdentifier: 'other' })
  receive({ ...response, notification: { date: 2, request: { ...request, identifier: 'other' } } })
  expect(open).toHaveBeenCalledOnce()
  receive({ ...response, notification: { date: 2, request } })
  expect(open).toHaveBeenCalledTimes(2)
  stop()
})

it('keeps nested local alerts visible through the official foreground handler and clears only this chat', async () => {
  await podNotifyPresenter.show({ identifier: request.identifier, ...request.content })
  expect(native.scheduleNotificationAsync).toHaveBeenCalledWith({
    ...request,
    content: { ...request.content, sound: 'default' },
    trigger: { channelId: 'sabo-replies' }
  })
  await expect(foregroundNotificationBehavior({ request })).resolves.toMatchObject({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false
  })
  native.getPresentedNotificationsAsync.mockResolvedValue([
    { request },
    { request: { identifier: 'official', content: { data: { hostId: 'h' } } } },
    {
      request: { identifier: 'sabo:h:2', content: { data: { sabo: { ...sabo, chatId: 'other' } } } }
    }
  ])
  await podNotifyPresenter.clearView({ ...sabo, chatId: 'live', itemsChatId: 'c' })
  expect(native.dismissNotificationAsync).toHaveBeenCalledOnce()
  expect(native.dismissNotificationAsync).toHaveBeenCalledWith(request.identifier)
})

it('clears Sabo alerts across hosts after an in-flight delivery finishes, leaving other alerts alone', async () => {
  native.dismissNotificationAsync.mockClear()
  const pending = Promise.withResolvers<string>()
  native.scheduleNotificationAsync.mockReturnValueOnce(pending.promise)
  const tray = [
    { request: { identifier: 'official' } },
    { request: { identifier: 'sabo:other:2' } }
  ]
  native.getPresentedNotificationsAsync.mockImplementationOnce(async () => [...tray])
  const shown = podNotifyPresenter.show({ identifier: request.identifier, ...request.content })
  const cleared = podNotifyPresenter.clearAll()
  await Promise.resolve()
  tray.push({ request })
  pending.resolve(request.identifier)
  await Promise.all([shown, cleared])
  expect(native.dismissNotificationAsync.mock.calls).toEqual([['sabo:other:2'], ['sabo:h:1']])
})

it('skips the Android test notification when the reply channel is disabled', async () => {
  native.scheduleNotificationAsync.mockClear()
  native.getNotificationChannelAsync.mockResolvedValueOnce({ importance: 0 })
  await expect(podNotifyPresenter.showTest?.()).resolves.toBe('channel-disabled')
  expect(native.getNotificationChannelAsync).toHaveBeenCalledWith('sabo-replies')
  expect(native.scheduleNotificationAsync).not.toHaveBeenCalled()

  native.getNotificationChannelAsync.mockRejectedValueOnce(new Error('Channel API unavailable'))
  await expect(podNotifyPresenter.showTest?.()).resolves.toBe('sent')
  expect(native.scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({ identifier: 'sabo:test', trigger: { channelId: 'sabo-replies' } })
  )
})
