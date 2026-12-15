import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { createPodAlertRuntime } from '../core/pod-notify-runtime'
import { startPodKeepAlive } from './pod-keepalive'

const native = vi.hoisted(() => ({
  start: vi.fn<(id: string) => Promise<string>>(),
  stop: vi.fn(),
  setReconnecting: vi.fn(),
  listeners: new Set<(id: string) => void>()
}))
vi.mock('./pod-chat-entry-flag', () => ({ POD_CHAT_ENTRY_ENABLED: true }))
vi.mock('react-native', () => ({
  NativeModules: { SaboKeepAlive: native },
  Platform: { OS: 'android' },
  AppRegistry: { registerHeadlessTask: () => {} },
  DeviceEventEmitter: {
    addListener(_name: string, listen: (id: string) => void) {
      native.listeners.add(listen)
      return { remove: () => native.listeners.delete(listen) }
    }
  }
}))

it('ignores cancelled starts and stale stop events, including a late rejection', async () => {
  const pending = Promise.withResolvers<string>()
  native.start.mockReturnValueOnce(pending.promise).mockResolvedValueOnce('started')
  const outcomes: string[] = []
  const old = startPodKeepAlive?.((reason) => outcomes.push(reason))
  old?.stop()
  old?.stop()
  startPodKeepAlive?.((reason) => outcomes.push(reason))
  const [first, second] = native.start.mock.calls
  pending.resolve('rejected')
  await pending.promise
  native.listeners.forEach((listen) => listen(first[0]))
  expect(outcomes).toEqual([])
  expect(native.stop.mock.calls).toEqual([first])
  native.listeners.forEach((listen) => listen(second[0]))
  expect(outcomes).toEqual(['stopped'])
  expect(native.listeners.size).toBe(0)
})

it.each(['rejected', 'stopped'])(
  'retains the preference across deferral until %s',
  async (result) => {
    const key = 'podchat.notify.settings.v1'
    const data = new Map([[key, '{"enabled":true,"keepAlive":true}']])
    const runtime = createPodAlertRuntime({
      getItem: async (name) => data.get(name) ?? null,
      setItem: async (name, value) => {
        data.set(name, value)
      }
    })
    native.start
      .mockClear()
      .mockResolvedValueOnce('deferred')
      .mockResolvedValueOnce(result === 'rejected' ? result : 'started')
    const facade = { ...createMockPodChat({ demoAlerts: true }), source: 'rpc' as const }
    runtime.setForeground(true)
    const unmount = runtime.mount({
      facade,
      view: null,
      presenter: {
        startKeepAlive: startPodKeepAlive,
        checkPermission: async () => true,
        requestPermission: async () => true,
        openSettings: async () => {},
        show: async () => {},
        dismiss: async () => {},
        clearAll: async () => {},
        clearView: async () => {}
      }
    })
    await vi.waitFor(() => expect(native.start).toHaveBeenCalledTimes(1))
    expect(native.listeners.size).toBe(0)
    expect(data.get(key)).toContain('"keepAlive":true')
    runtime.setForeground(false)
    runtime.setForeground(true)
    expect(native.start).toHaveBeenCalledTimes(2)
    if (result === 'stopped') {
      native.listeners.forEach((listen) => listen(native.start.mock.calls[1][0]))
    }
    await vi.waitFor(() => expect(data.get(key)).toContain('"keepAlive":false'))
    unmount()
  }
)
