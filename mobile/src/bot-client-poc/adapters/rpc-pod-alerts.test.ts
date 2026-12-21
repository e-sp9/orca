import { expect, it, vi } from 'vitest'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { rpcPodAlerts } from './rpc-pod-alerts'
import type { ConnectionState } from '../../transport/connection/connection-state'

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
  const close = rpcPodAlerts(client).subscribe(receive)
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
  close()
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

it.each(['end', 'error'])(
  'recovers from %s before and after ready and never after close',
  (type) => {
    vi.useFakeTimers()
    try {
      const { client, streams } = fakeRpcClient({})
      let reconnect = () => {}
      client.onStateChange = (listen) => {
        reconnect = () => listen('connected')
        return () => {}
      }
      const receive = vi.fn()
      const states: string[] = []
      const close = rpcPodAlerts(client).subscribe(receive, (value) => states.push(value.state))
      streams[0]({ type })
      reconnect()
      vi.advanceTimersByTime(999)
      expect(streams).toHaveLength(1)
      vi.advanceTimersByTime(1)
      streams[1](ready)
      expect(states).toEqual(['connecting', 'retrying', 'subscribed'])
      streams[1]({ type })
      streams[1](event)
      expect(streams).toHaveLength(2)
      vi.runOnlyPendingTimers()
      expect(streams).toHaveLength(3)
      streams[2](ready)
      streams[2](event)
      streams[2]({ type })
      close()
      reconnect()
      vi.runOnlyPendingTimers()
      expect(streams).toHaveLength(3)
      expect(receive.mock.calls).toEqual([[ready], [ready], [event]])
    } finally {
      vi.useRealTimers()
    }
  }
)

it('backs off across accepted but empty streams until a valid live event arrives', () => {
  vi.useFakeTimers()
  const { client, streams } = fakeRpcClient({})
  const close = rpcPodAlerts(client).subscribe(() => {})
  try {
    for (const delay of [1000, 2000, 5000, 15_000, 30_000, 30_000]) {
      const count = streams.length
      const receive = streams[count - 1]
      receive(ready)
      receive({ type: 'error' })
      vi.advanceTimersByTime(delay - 1)
      expect(streams).toHaveLength(count)
      vi.advanceTimersByTime(1)
      expect(streams).toHaveLength(count + 1)
    }
    const live = streams[6]
    live(ready)
    live(event)
    live({ type: 'end' })
    vi.advanceTimersByTime(1000)
    expect(streams).toHaveLength(8)
  } finally {
    close()
    vi.useRealTimers()
  }
})

it.each([
  ['method_not_found', 'unsupported'],
  ['unauthorized', 'error'],
  ['permission_denied', 'error']
])('keeps a %s refusal even after the socket reconnects', (code, state) => {
  vi.useFakeTimers()
  const { client, streams } = fakeRpcClient({})
  let reconnect = () => {}
  client.onStateChange = (listen) => {
    reconnect = () => listen('connected')
    return () => {}
  }
  const states: unknown[] = []
  const close = rpcPodAlerts(client).subscribe(
    () => {},
    (value) => states.push(value)
  )
  try {
    streams[0]({ type: 'error', error: { code, message: 'No subscription' } })
    reconnect()
    vi.advanceTimersByTime(60_000)
    expect(streams).toHaveLength(1)
    expect(states.at(-1)).toEqual({ state, error: 'No subscription' })
  } finally {
    close()
    vi.useRealTimers()
  }
})

it('retries one subscription after the 30-second ready timeout and stops on close', () => {
  vi.useFakeTimers()
  const { client, streams } = fakeRpcClient({})
  const status = vi.fn()
  const close = rpcPodAlerts(client).subscribe(() => {}, status)
  try {
    vi.advanceTimersByTime(29_999)
    expect(status).toHaveBeenLastCalledWith({ state: 'connecting' })
    vi.advanceTimersByTime(1)
    expect(status).toHaveBeenLastCalledWith({
      state: 'retrying',
      error: '通知の購読がタイムアウトしました'
    })
    expect(streams).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    expect(streams).toHaveLength(2)
    close()
    vi.advanceTimersByTime(60_000)
    expect(streams).toHaveLength(2)
  } finally {
    close()
    vi.useRealTimers()
  }
})

it('reports an authentication error during the first handshake', () => {
  const { client, streams } = fakeRpcClient({})
  let update = (_state: ConnectionState) => {}
  client.getState = () => 'connecting'
  client.onStateChange = (listen) => {
    update = listen
    return () => {}
  }
  const status = vi.fn()
  const close = rpcPodAlerts(client).subscribe(() => {}, status)
  try {
    update('connecting')
    update('handshaking')
    expect(status.mock.calls.every(([value]) => value.state === 'connecting')).toBe(true)
    expect(streams).toHaveLength(1)
    update('auth-failed')
    expect(status).toHaveBeenLastCalledWith({
      state: 'error',
      error: '接続先の認証に失敗しました'
    })
  } finally {
    close()
  }
})
