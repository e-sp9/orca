import { expect, it, vi } from 'vitest'
import {
  RuntimeMobileNotificationController,
  type OwnerNotice
} from '@orca/test-host/main/runtime/push/notifications/runtime-mobile-notification-controller'
import { phoneBotSchema } from '../../bots/host-bots-operations'
import type { PodAlertFrame } from '../core/pod-notify-model'
import { podAlertTarget } from '../core/pod-notify-target'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { rpcPodAlerts } from './rpc-pod-alerts'
import { podBotFromListing } from './rpc-pod-chat-lists'

// Load desktop entry points at runtime so the phone typecheck does not include OrcaRuntimeService.
type Method = {
  name: string
  params: { parse(value: unknown): unknown }
  handler(params: unknown, context: unknown, emit?: (value: unknown) => void): Promise<unknown>
}
type Notify = { notify(notice: OwnerNotice): void }

function json(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value))
}

const { NOTIFICATION_METHODS } = await vi.importActual<{ NOTIFICATION_METHODS: Method[] }>(
  '@orca/test-host/main/runtime/rpc/methods/notifications/notifications'
)
const { notifyBotItemQuestion } = await vi.importActual<{
  notifyBotItemQuestion(deps: Notify, bot: unknown, item: unknown, write: unknown[]): void
}>('@orca/test-host/main/bots/bot-item-question-notice')
const { notifyBotCouldNotFinish } = await vi.importActual<{
  notifyBotCouldNotFinish(
    deps: Notify,
    bot: unknown,
    automation: unknown,
    notice: unknown,
    sessionId: string
  ): void
}>('@orca/test-host/main/bots/bot-could-not-finish')

it('routes live and replayed desktop owner notices to the bot from the phone listing', async () => {
  const bot = phoneBotSchema.parse({
    id: 'release',
    name: 'Release',
    folder: 'release',
    folderWorkspaceId: 'f4a7d764-d719-499b-a23d-05f7732ed206',
    agent: 'claude',
    paused: false,
    avatar: null,
    chatSessionId: 'home',
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    slack: null,
    linear: null,
    github: null,
    google: false
  })
  const bots = [podBotFromListing(bot, {})]
  const controller = new RuntimeMobileNotificationController()
  let cleanup = () => {}
  const runtime = {
    registerSubscriptionCleanup(_id: string, stop: () => void) {
      cleanup = stop
    },
    onNotificationDispatched: controller.onDispatched.bind(controller),
    getMobileNotificationEpoch: () => controller.getEpoch(),
    getMissedNotificationsSince: controller.getMissedSince.bind(controller)
  }
  function invoke(name: string, params: unknown, emit?: (value: unknown) => void) {
    const method = NOTIFICATION_METHODS.find((entry) => entry.name === name)
    if (!method) {
      throw new Error(name)
    }
    return method.handler(method.params.parse(json(params)), { runtime }, emit)
  }
  const { client } = fakeRpcClient({
    'notifications.getMissedSince': async (params) =>
      json(await invoke('notifications.getMissedSince', params))
  })
  let stream: Promise<unknown> | undefined
  client.subscribe = (method, params, receive) => {
    stream = invoke(method, params, (frame) => receive(json(frame)))
    return () => cleanup()
  }
  const frames: PodAlertFrame[] = []
  const source = rpcPodAlerts(client)
  const close = source.subscribe((frame) => frames.push(frame))
  const deps: Notify = { notify: (notice) => controller.dispatchOwnerNotice(notice, undefined) }
  notifyBotItemQuestion(deps, bot, { uid: 'task', number: 42, title: 'Release' }, [
    { kind: 'status', id: 'ask', data: { to: 'needs_you' } }
  ])
  notifyBotCouldNotFinish(
    deps,
    bot,
    { name: 'Build' },
    { title: 'Failed', body: 'Build failed' },
    'build-session'
  )
  controller.dismiss('bot-item-ask:task:ask')
  close()
  await stream
  const epoch = controller.getEpoch()
  expect(frames[0]).toMatchObject({ type: 'ready', epoch })
  expect(frames.slice(1)).toMatchObject([
    { notificationSeq: 1, notificationId: 'bot-item-ask:task:ask', desktopAway: true },
    { notificationSeq: 2, notificationId: 'bot-could-not-finish:release:Build' },
    { notificationSeq: 3, type: 'dismiss', notificationId: 'bot-item-ask:task:ask' }
  ])
  const page = await source.missed({ epoch, seq: 0 }, new AbortController().signal)
  expect(page).toEqual({ epoch, notifications: frames.slice(1) })
  expect(
    page.notifications.flatMap((event) =>
      event.type === 'notification' ? [podAlertTarget('mac', bots, event)] : []
    )
  ).toEqual([
    { v: 1, hostId: 'mac', botId: 'release', kind: 'item', itemUid: 'task', chatId: null },
    {
      v: 1,
      hostId: 'mac',
      botId: 'release',
      kind: 'failed',
      itemUid: null,
      chatId: 'build-session'
    }
  ])
})
