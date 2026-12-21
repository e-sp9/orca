import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodAlert, PodAlertPresenter, PodDiagnostics } from './pod-notify-model'
import { createPodAlertRuntime } from './pod-notify-runtime'
import {
  POD_NOTIFY_DEFAULTS,
  podNotifySettings,
  podNotifyWatermark,
  type PodNotifySettings
} from './pod-notify-settings'
import { storedEntry } from './pod-stored-entry'

function phone() {
  const data = new Map([['podchat.notify.settings.v1', '{"enabled":true,"keepAlive":true}']])
  const storage = {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      data.set(key, value)
    }
  }
  const runtime = createPodAlertRuntime(storage)
  const desktop = createMockPodChat({ demoAlerts: true })
  const shown: PodAlert[] = []
  let service: ((reason: 'stopped' | 'deferred') => void) | undefined
  let started: (() => void) | undefined
  let held = false
  const states: string[] = []
  const getHost = desktop.getHost
  let connecting = false
  desktop.getHost = () => (connecting ? { ...getHost(), state: 'connecting' } : getHost())
  const facade = {
    ...desktop,
    source: 'rpc' as const,
    openDirectAlerts() {
      held = true
      return {
        facade: desktop,
        release: () => {
          held = false
        }
      }
    }
  }
  const presenter: PodAlertPresenter = {
    startKeepAlive(stop, onStarted) {
      if (service) {
        throw new Error('second service')
      }
      service = stop
      started = onStarted
      return {
        stop: () => {
          service = undefined
          started = undefined
        },
        setStatus: (value) => {
          states.push(value)
        }
      }
    },
    checkPermission: async () => true,
    requestPermission: async () => true,
    openSettings: async () => {},
    show: async (alert) => {
      shown.push(alert)
    },
    dismiss: async () => {},
    clearAll: async () => {},
    clearView: async () => {}
  }
  return {
    facade,
    runtime,
    shown,
    states,
    connect(value: boolean) {
      connecting = !value
      desktop.alerts?.demo?.('direct', null)
    },
    mount: (report?: (diagnostics: PodDiagnostics) => void) =>
      runtime.mount({ facade, presenter, report }),
    started: () => started?.(),
    running: () => !!service,
    held: () => held,
    stop: () => service?.('stopped'),
    settings: podNotifySettings(storage),
    watermark: podNotifyWatermark(storage, 'mock')
  }
}

it('reports connection and service changes once each', async () => {
  const app = phone()
  const report = vi.fn()
  app.runtime.setForeground(true)
  const detach = app.mount(report)
  try {
    await vi.waitFor(() =>
      expect(report).toHaveBeenLastCalledWith({ state: 'subscribed', running: false })
    )
    report.mockClear()
    app.started()
    app.connect(false)
    app.connect(false)
    app.connect(true)
    app.connect(true)
    expect(report.mock.calls).toEqual([
      [{ state: 'subscribed', error: undefined, running: true }],
      [{ state: 'retrying', error: undefined, running: true }],
      [{ state: 'subscribed', error: undefined, running: true }]
    ])
  } finally {
    detach()
  }
})

it('never starts behind the screen or on Relay, and releases the direct-only owner on stop', async () => {
  const app = phone()
  const { alerts } = app.facade
  alerts?.demo?.('relay', null)
  const detach = app.mount()
  await vi.waitFor(async () => expect(await app.watermark.load()).toBeTruthy())
  app.runtime.setForeground(true)
  expect(app.running()).toBe(false)
  alerts?.demo?.('direct', null)
  expect(app.running()).toBe(true)
  app.runtime.setForeground(false)
  alerts?.demo?.('relay', null)
  expect(app.running()).toBe(false)
  alerts?.demo?.('direct', null)
  expect(app.running()).toBe(false)
  app.runtime.setForeground(true)
  app.runtime.setForeground(false)
  detach()
  expect(app.held()).toBe(true)
  alerts?.demo?.('reply', null)
  await vi.waitFor(() =>
    expect(app.shown.map((alert) => alert.data.sabo.chatId)).toEqual(['release:notes'])
  )
  app.stop()
  expect(app.held()).toBe(false)
  expect(app.running()).toBe(false)
  await vi.waitFor(async () => expect((await app.settings.load())?.keepAlive).toBe(false))
})

it('keeps an early live reply behind the bot index and serializes a handoff with its cursor', async () => {
  const app = phone()
  const list = app.facade.listBots
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof list>>>()
  app.facade.listBots = () => pending.promise
  app.runtime.setForeground(true)
  const detach = app.mount()
  await vi.waitFor(() => expect(app.running()).toBe(true))
  app.facade.alerts?.demo?.('reply', null)
  expect(await app.watermark.load()).toBeNull()
  pending.resolve(await list())
  await vi.waitFor(() => expect(app.shown).toHaveLength(1))
  app.runtime.setForeground(false)
  detach()
  app.facade.alerts?.demo?.('item', null)
  await vi.waitFor(async () => expect((await app.watermark.load())?.seq).toBe(2))
  expect(app.shown.map((alert) => alert.data.sabo.kind)).toEqual(['done', 'item'])
  app.stop()
})

it('fences queued live frames synchronously when the shared setting is turned off', async () => {
  const app = phone()
  app.runtime.setForeground(true)
  const detach = app.mount()
  const saved = storedEntry(
    app.settings,
    POD_NOTIFY_DEFAULTS,
    (value, patch: Partial<PodNotifySettings>) => ({ ...value, ...patch })
  )
  await vi.waitFor(async () => expect((await app.watermark.load())?.seq).toBe(0))
  app.facade.alerts?.demo?.('reply', null)
  saved.change({ enabled: false, keepAlive: false })
  app.facade.alerts?.demo?.('item', null)
  expect(app.running()).toBe(false)
  await saved.whenSaved()
  expect(app.shown).toEqual([])
  expect((await app.watermark.load())?.seq).toBe(0)
  detach()
})

it('bounds one continuous outage across handoff without losing opt-in', async () => {
  const app = phone()
  app.runtime.setForeground(true)
  const detach = app.mount()
  await vi.waitFor(() => expect(app.running()).toBe(true))
  vi.useFakeTimers()
  try {
    app.runtime.setForeground(false)
    app.connect(false)
    vi.advanceTimersByTime(14 * 60_000)
    app.connect(true)
    app.connect(false)
    vi.advanceTimersByTime(10 * 60_000)
    detach()
    app.connect(false)
    expect(app.held()).toBe(true)
    expect(app.states).toEqual(['subscribed', 'retrying', 'subscribed', 'retrying'])
    vi.advanceTimersByTime(5 * 60_000)
    expect(app.running()).toBe(false)
    expect(app.held()).toBe(false)
    expect((await app.settings.load())?.keepAlive).toBe(true)
  } finally {
    vi.useRealTimers()
  }
  app.connect(true)
  const leave = app.mount()
  app.runtime.setForeground(true)
  await vi.waitFor(() => expect(app.running()).toBe(true))
  leave()
})
