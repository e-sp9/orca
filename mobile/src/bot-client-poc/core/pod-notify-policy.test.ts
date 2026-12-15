import { getNotificationNavigationTarget } from '../../notifications/navigation/notification-routing'
import { it, expect } from 'vitest'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { podAlertFor, podAlertId, podCatchup } from './pod-notify-policy'
import { POD_NOTIFY_DEFAULTS } from './pod-notify-settings'
import type { PodAlertEvent } from './pod-notify-model'

const bot = { id: 'b', workspaceId: 'folder:f', homeChatId: 'home' }
const settings = { ...POD_NOTIFY_DEFAULTS, enabled: true }
const context = { hostId: 'mac', bots: [bot], view: null, settings }
const view = { hostId: 'mac', botId: 'b', chatId: 'side', itemsChatId: 'original' }
const now = 1_000_000
const event = (seq: number) =>
  ({
    type: 'notification',
    source: 'agent-task-complete',
    title: 'Bot',
    body: 'Ready',
    worktreeId: bot.workspaceId,
    paneKey: chatPaneKey('side'),
    notificationEpoch: 'run',
    notificationSeq: seq,
    notificationId: `id${seq}`,
    agentState: 'done',
    emittedAt: now
  }) as const
const reply = event(1)
const blocked = { ...reply, agentState: 'blocked' }
const item = {
  ...reply,
  source: 'plugin',
  notificationId: 'bot-item-ask:i:e',
  paneKey: 'bot-item:i'
}
const failed = {
  ...reply,
  source: 'plugin',
  notificationId: 'bot-could-not-finish:b:x',
  paneKey: undefined
}
const dismiss: PodAlertEvent = {
  type: 'dismiss',
  notificationId: 'id5',
  notificationEpoch: 'run',
  notificationSeq: 7
}

it('nests the only routing data, ignores ordinary terminals and sends unowned blocked work to the list', () => {
  expect(getNotificationNavigationTarget(podAlertFor(reply, context)?.data)).toBeNull()
  expect(podAlertFor(reply, context)?.data).toEqual({
    sabo: { v: 1, hostId: 'mac', botId: 'b', chatId: 'side', kind: 'done', itemUid: null }
  })
  expect(podAlertFor({ ...blocked, worktreeId: 'child' }, context)?.data.sabo).toMatchObject({
    botId: null,
    chatId: null,
    kind: 'blocked'
  })
  expect(podAlertFor({ ...reply, worktreeId: 'child' }, context)).toBeNull()
  expect(podAlertFor({ ...blocked, paneKey: 'terminal:1' }, context)?.data.sabo).toMatchObject({
    botId: 'b',
    kind: 'blocked',
    chatId: null
  })
  expect(
    podAlertFor({ ...reply, paneKey: chatPaneKey('original') }, { ...context, view })
  ).toBeNull()
  expect(podAlertFor({ ...reply, paneKey: 'terminal:1' }, context)).toBeNull()
  expect(podAlertFor({ ...reply, source: 'terminal-bell' }, context)).toBeNull()
  expect(podAlertFor({ ...item, notificationId: 'other' }, context)).toBeNull()
  expect(podAlertFor(failed, context)?.data.sabo).toMatchObject({ kind: 'failed', chatId: 'home' })
  expect(podAlertFor(item, context)?.data.sabo).toMatchObject({ kind: 'item', itemUid: 'i' })
  expect(podAlertId('mac', { ...reply, notificationId: undefined })).toBe('sabo:mac:run:1')
  expect(podAlertId('phone', item)).toBe('sabo:phone:bot-item-ask:i:e')
})

it('applies independent switches, presence and the visible chat or whole bot for items', () => {
  for (const e of [reply, blocked, item]) {
    expect(podAlertFor(e, { ...context, view })).toBeNull()
    expect(podAlertFor(e, { ...context, view: { ...view, hostId: 'other' } })).toBeTruthy()
    expect(podAlertFor(e, { ...context, settings: POD_NOTIFY_DEFAULTS })).toBeNull()
    expect(podAlertFor({ ...e, desktopAway: false }, context)).toBeNull()
    expect(
      podAlertFor(
        { ...e, desktopAway: false },
        { ...context, settings: { ...settings, awayOnly: false } }
      )
    ).toBeTruthy()
  }
  const other = { ...context, view: { ...view, chatId: 'other' } }
  expect(podAlertFor(item, other)).toBeNull()
  expect(podAlertFor(blocked, other)).toBeTruthy()
  for (const e of [item, blocked]) {
    expect(podAlertFor(e, { ...context, settings: { ...settings, questions: false } })).toBeNull()
  }
  for (const e of [reply, failed]) {
    expect(podAlertFor(e, { ...context, settings: { ...settings, replies: false } })).toBeNull()
  }
})

it('takes only three latest eligible distinct alerts, after dismissals, and advances past suppressed events', () => {
  const rows = [
    event(1),
    event(4),
    event(2),
    event(3),
    event(5),
    event(6),
    event(6),
    dismiss,
    { ...event(8), desktopAway: false }
  ]
  const start = podCatchup(rows, null, 'run', context, now)
  expect(start.alerts).toEqual([])
  expect(start.mark).toEqual({ epoch: 'run', seq: 8 })
  const batch = podCatchup(rows, { epoch: 'run', seq: 1 }, 'run', context, now)
  expect(batch.alerts).toEqual([event(3), event(4), event(6)])
  expect(batch.dismiss).toEqual(['sabo:mac:id5'])
  expect(podCatchup(rows, batch.mark, 'run', context, now).alerts).toEqual([])
  const replacement = { ...event(9), notificationId: 'id5' }
  expect(
    podCatchup([...rows, replacement], { epoch: 'run', seq: 4 }, 'run', context, now).alerts
  ).toEqual([event(6), replacement])
})

it('restarts a reset sequence and applies the ten minute limit only across epochs', () => {
  const rows = [
    { ...event(1), emittedAt: now - 600001 },
    { ...event(2), emittedAt: now - 600000 },
    { ...event(3), emittedAt: undefined }
  ]
  const reset = podCatchup(rows, { epoch: 'old', seq: 90 }, 'run', context, now)
  expect(reset.alerts).toEqual([rows[1]])
  expect(reset.mark.seq).toBe(3)
  expect(podCatchup(rows, { epoch: 'run', seq: 0 }, 'run', context, now).alerts).toHaveLength(3)
})
