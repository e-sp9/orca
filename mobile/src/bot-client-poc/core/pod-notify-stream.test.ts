import { expect, it, vi } from 'vitest'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { startPodAlerts } from './pod-notify-stream'
import type { PodAlertEvent, PodAlertFrame, PodAlertSource, PodWatermark } from './pod-notify-model'
import { POD_NOTIFY_DEFAULTS, podNotifySettings, podNotifyWatermark } from './pod-notify-settings'
import { createPodMemoryStore } from './pod-stored'
import { storedEntry } from './pod-stored-entry'

const ready = { type: 'ready', subscriptionId: 'a', epoch: 'e' } as const

it('loads an enabled v1 setting even when the migration cannot be persisted', async () => {
  const setItem = vi.fn(async (_key: string, _value: string) => {
    throw new Error('Storage is read-only')
  })
  const entry = storedEntry(
    podNotifySettings({
      getItem: async () => '{"v":1,"enabled":true,"awayOnly":true}',
      setItem
    }),
    POD_NOTIFY_DEFAULTS,
    (previous, patch: Partial<typeof POD_NOTIFY_DEFAULTS>) => ({ ...previous, ...patch })
  )
  await vi.waitFor(() => expect(entry.snapshot.status).toBe('loaded'))
  expect(entry.snapshot.value).toMatchObject({ enabled: true, awayOnly: false })
  expect(setItem).toHaveBeenCalledOnce()
  expect(JSON.parse(setItem.mock.calls[0][1])).toMatchObject({ v: 2, awayOnly: false })
})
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
    checkPermission: async () => true,
    clearAll: async () => {},
    requestPermission: async () => true,
    openSettings: async () => {},
    show: vi.fn(async () => {}),
    dismiss: vi.fn(async () => {}),
    clearView: async () => {}
  }
  const stream = startPodAlerts(source, store, presenter, () => ({
    hostId: 'host',
    bots: [{ id: 'b', workspaceId: 'f', homeChatId: 'home' }],
    settings: { ...POD_NOTIFY_DEFAULTS, enabled: true }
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
  for (const [index, body] of ['3', '4', '5'].entries()) {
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
  expect(await podNotifyWatermark(storage, 'a', 100).load()).toBeNull()
  const hostB = podNotifyWatermark(storage, 'b', 100)
  await hostB.save({ epoch: 'other', seq: 2 })
  expect(await hostB.load()).toEqual({ epoch: 'other', seq: 2 })
  expect(await podNotifyWatermark(storage, 'b', 200).load()).toBeNull()
  expect([...data.keys()]).toEqual([
    'podchat.notify.settings.v1',
    'podchat.notify.watermark.v1.a',
    'podchat.notify.watermark.v1.b'
  ])
})

it('retries a failed replay from the saved cursor without repeating concurrent live alerts', async () => {
  const first = Promise.withResolvers<{ epoch: string; notifications: PodAlertEvent[] }>()
  const since = { epoch: 'e', seq: 10 }
  const gap = { ...alert(12), notificationId: 'gap' }
  const missed = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({
      epoch: 'e',
      notifications: [gap, alert(15), alert(16)]
    })
  const { stream, store, presenter, emit } = connect(missed, since)
  emit(ready)
  emit(alert(15))
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledOnce())
  first.reject(new Error('disconnected'))
  await first.promise.catch(() => {})
  emit(alert(16))
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledTimes(2))
  expect(await store.load()).toEqual(since)
  stream.resume()
  expect(missed).toHaveBeenLastCalledWith(since, expect.any(AbortSignal))
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 16 }))
  expect(presenter.show).toHaveBeenCalledTimes(3)
  expect(presenter.show).toHaveBeenLastCalledWith(expect.objectContaining({ body: '12' }))
  stream.close()
})

it('saves a live delivery that finishes after close without delivering later queued events', async () => {
  const pending = Promise.withResolvers<void>()
  const { stream, store, presenter, emit } = connect(async () => ({
    epoch: 'e',
    notifications: []
  }))
  emit(ready)
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 0 }))
  presenter.show.mockReturnValueOnce(pending.promise)
  emit(alert(1))
  emit(alert(2))
  await vi.waitFor(() => expect(presenter.show).toHaveBeenCalledOnce())
  stream.close()
  pending.resolve()
  await vi.waitFor(async () => expect(await store.load()).toEqual({ epoch: 'e', seq: 1 }))
  expect(presenter.show).toHaveBeenCalledOnce()
})

it('repairs a failed replay while still connected without displaying the live overlap twice', async () => {
  vi.useFakeTimers()
  const gap = { ...alert(2), notificationId: 'gap' }
  let attempt = 0
  const { stream, store, presenter, emit } = connect(
    async () => {
      if (++attempt < 3) {
        throw new Error('temporarily unavailable')
      }
      return { epoch: 'e', notifications: [gap, alert(3)] }
    },
    { epoch: 'e', seq: 1 }
  )
  try {
    emit(ready)
    emit(alert(3))
    await vi.advanceTimersByTimeAsync(2999)
    expect(await store.load()).toEqual({ epoch: 'e', seq: 1 })
    await vi.advanceTimersByTimeAsync(1)
    expect(await store.load()).toEqual({ epoch: 'e', seq: 3 })
    expect(presenter.show).toHaveBeenCalledTimes(2)
    expect(presenter.show).toHaveBeenLastCalledWith(expect.objectContaining({ body: '2' }))
  } finally {
    stream.close()
    vi.useRealTimers()
  }
})

it.each([undefined, 1])(
  'migrates awayOnly once from version %s and keeps a later opt-in',
  async (v) => {
    let raw = JSON.stringify({ v, enabled: true, enabledAt: 17, awayOnly: true, questions: false })
    const storage = {
      getItem: async () => raw,
      setItem: async (_key: string, value: string) => {
        raw = value
      }
    }
    const store = podNotifySettings(storage)
    const value = await store.load()
    expect(JSON.parse(raw)).toMatchObject({
      v: 2,
      awayOnly: false,
      enabled: true,
      enabledAt: 17,
      questions: false
    })
    expect(value?.awayOnly).toBe(false)
    await store.save({ ...POD_NOTIFY_DEFAULTS, ...value, awayOnly: true })
    expect((await podNotifySettings(storage).load())?.awayOnly).toBe(true)
  }
)
