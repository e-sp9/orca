import { expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodAlert, PodAlertPresenter } from './pod-notify-model'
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
  let service: (() => void) | undefined
  let held = false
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
    startKeepAlive(stop) {
      if (service) {
        throw new Error('second service')
      }
      service = stop
      return () => {
        service = undefined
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
    mount: () => runtime.mount({ facade, presenter, view: null }),
    running: () => !!service,
    held: () => held,
    stop: () => service?.(),
    settings: podNotifySettings(storage),
    watermark: podNotifyWatermark(storage, 'mock')
  }
}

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
