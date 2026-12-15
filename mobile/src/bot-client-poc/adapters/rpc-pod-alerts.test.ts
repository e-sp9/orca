import { expect, it, vi } from 'vitest'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { rpcPodAlerts } from './rpc-pod-alerts'

const ready = { type: 'ready', epoch: 'run', subscriptionId: 'stream' }
const event = {
  type: 'notification',
  source: 'plugin',
  title: 'Question',
  body: 'Approve?',
  notificationEpoch: 'run',
  notificationSeq: 2
}
const dismiss = {
  type: 'dismiss',
  notificationId: 'q',
  notificationEpoch: 'run',
  notificationSeq: 3
}

it('subscribes without opting in to suppressed events and only passes validated frames', () => {
  const { client, streams, calls } = fakeRpcClient({})
  const receive = vi.fn()
  rpcPodAlerts(client).subscribe(receive)
  expect(calls).toEqual([{ method: 'notifications.subscribe', params: {} }])
  for (const frame of [
    null,
    { type: 'ready' },
    ready,
    { ...event, notificationSeq: 1.1 },
    { ...event, desktopAway: 'yes' },
    event,
    { ...dismiss, notificationId: '' },
    dismiss,
    { type: 'end' }
  ]) {
    streams[0](frame)
  }
  expect(receive.mock.calls).toEqual([[ready], [event], [dismiss]])
})

it('sends the epoch and last seen sequence, retaining valid siblings but rejecting an invalid page', async () => {
  const { client, calls } = fakeRpcClient({
    'notifications.getMissedSince': () => ({ epoch: 'run', notifications: [event, {}, dismiss] })
  })
  const signal = new AbortController().signal
  const mark = { epoch: 'old', seq: 41 }
  expect(await rpcPodAlerts(client).missed(mark, signal)).toEqual({
    epoch: 'run',
    notifications: [event, dismiss]
  })
  expect(calls).toEqual([
    { method: 'notifications.getMissedSince', params: { epoch: 'old', lastSeenSeq: 41 } }
  ])
  const invalid = fakeRpcClient({
    'notifications.getMissedSince': () => ({ epoch: 5, notifications: [] })
  })
  await expect(rpcPodAlerts(invalid.client).missed(mark, signal)).rejects.toThrow()
})
