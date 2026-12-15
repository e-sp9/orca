import { expect, it, vi } from 'vitest'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { startPodAlerts } from './pod-notify-stream'
import type { PodAlertEvent, PodAlertFrame, PodAlertSource, PodWatermark } from './pod-notify-model'
import { POD_NOTIFY_DEFAULTS, podNotifySettings, podNotifyWatermark } from './pod-notify-settings'
import { createPodMemoryStore } from './pod-stored'

const ready = { type: 'ready', subscriptionId: 'a', epoch: 'e' } as const
const alert = (notificationSeq: number) =>
  ({
    type: 'notification',
    notificationSeq,
    notificationEpoch: 'e',
    notificationId: 'q',
    title: 'Q',
    body: String(notificationSeq),
    source: 'agent-task-complete',
    agentState: 'blocked',
    worktreeId: 'f',
    paneKey: chatPaneKey('side')
  }) as const

function connect(missed: PodAlertSource['missed'], initial: PodWatermark | null = null) {
  const store = createPodMemoryStore(initial)
  let emit: (frame: PodAlertFrame) => void = () => {}
  const source: PodAlertSource = {
    missed,
    subscribe(listener) {
      emit = listener
      return () => {}
    }
  }
  const presenter = {
    requestPermission: async () => true,
    openSettings: async () => {},
    show: vi.fn(async () => {}),
    dismiss: vi.fn(async () => {}),
    clearView: async () => {}
  }
  const stream = startPodAlerts(source, store, presenter, () => ({
    hostId: 'host',
    bots: [{ id: 'b', workspaceId: 'f', homeChatId: 'home' }],
    settings: { ...POD_NOTIFY_DEFAULTS, enabled: true },
    view: null
  }))
  return { store, emit, stream, presenter }
}

it('seeds the cursor silently on first connection, even if the next resume replays the entire window', async () => {
  const missed = vi.fn(async () => ({ epoch: 'e', notifications: [alert(10)] }))
  const { emit, store, stream, presenter } = connect(missed)
  emit(ready)
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 10 }))
  stream.resume()
  await vi.waitFor(() => expect(missed).toHaveBeenCalledTimes(2))
  expect(missed).toHaveBeenLastCalledWith({ epoch: 'e', seq: 10 }, expect.any(AbortSignal))
  expect(presenter.show).not.toHaveBeenCalled()
  stream.close()
})

it('deduplicates the live/replay overlap, replaces by stable id, and applies the subsequent dismissal', async () => {
  const read = Promise.withResolvers<{ epoch: string; notifications: PodAlertEvent[] }>()
  const { emit, store, stream, presenter } = connect(() => read.promise, { epoch: 'e', seq: 1 })
  emit(ready)
  emit(alert(4))
  emit(alert(4))
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledOnce())
  read.resolve({ epoch: 'e', notifications: [alert(3), alert(4)] })
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledTimes(1))
  emit(alert(5))
  emit({ type: 'dismiss', notificationEpoch: 'e', notificationId: 'q', notificationSeq: 6 })
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 6 }))
  expect(presenter.show).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ identifier: 'sabo:host:q', body: '4' })
  )
  expect(presenter.show).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ identifier: 'sabo:host:q', body: '5' })
  )
  expect(presenter.dismiss).toHaveBeenCalledWith('sabo:host:q')
  stream.close()
})

it('keeps a later replayed dismissal and fills the three places after excluding a live reply', async () => {
  const read = Promise.withResolvers<{ epoch: string; notifications: PodAlertEvent[] }>()
  const { emit, presenter, store, stream } = connect(() => read.promise, { epoch: 'e', seq: 1 })
  emit(ready)
  emit(ready)
  emit(alert(6))
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledOnce())
  read.resolve({
    epoch: 'e',
    notifications: [
      ...[2, 3, 4, 5].map((i) => ({ ...alert(i), notificationId: `q${i}` })),
      alert(6),
      { type: 'dismiss', notificationId: 'q', notificationSeq: 7, notificationEpoch: 'e' }
    ]
  })
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 7 }))
  expect(presenter.dismiss).toHaveBeenCalledWith('sabo:host:q')
  expect(presenter.show).toHaveBeenCalledTimes(4)
  stream.close()
})

it('discards an old connection response after a new ready and keeps the retained replay ordered', async () => {
  const old = Promise.withResolvers<{ epoch: string; notifications: PodAlertEvent[] }>()
  const rows = [2, 3, 4, 5].map((i) => ({ ...alert(i), notificationId: `q${i}` }))
  const missed = vi
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue({ epoch: 'e', notifications: rows })
  const { emit, stream, presenter } = connect(missed, { epoch: 'e', seq: 1 })
  emit(ready)
  await vi.waitFor(() => expect(missed).toHaveBeenCalledOnce())
  emit(ready)
  old.resolve({ epoch: 'e', notifications: [alert(8)] })
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledTimes(3))
  for (const [index, body] of ['5', '4', '3'].entries()) {
    expect(presenter.show).toHaveBeenNthCalledWith(index + 1, expect.objectContaining({ body }))
  }
  stream.close()
})

it('isolates host watermarks and demo settings and never opts in from malformed data', async () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      data.set(key, value)
    }
  }
  const settings = podNotifySettings(storage)
  data.set('podchat.notify.settings.v1', '{"enabled":"yes"}')
  expect(await settings.load()).toBeNull()
  await settings.save({ ...POD_NOTIFY_DEFAULTS, enabled: true })
  expect((await podNotifySettings(storage).load())?.enabled).toBe(true)
  expect(await podNotifySettings(storage, true).load()).toBeNull()
  await podNotifyWatermark(storage, 'a').save({ epoch: 'e', seq: 4 })
  expect(await podNotifyWatermark(storage, 'b').load()).toBeNull()
  expect([...data.keys()]).toEqual(['podchat.notify.settings.v1', 'podchat.notify.watermark.v1.a'])
})
