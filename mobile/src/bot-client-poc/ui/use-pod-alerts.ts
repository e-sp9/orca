import { notifyJa } from '../locales/pod-notify-ja'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodDiagnostics,
  PodAlertTarget,
  PodAlertPresenter,
  PodDemoAlert
} from '../core/pod-notify-model'
import {
  POD_NOTIFY_DEFAULTS,
  podNotifySettings,
  type PodNotifySettings
} from '../core/pod-notify-settings'
import { createPodAlertRuntime } from '../core/pod-notify-runtime'
import {
  podAlertDestination,
  type PodAlertDestination,
  type PodNotifyBot
} from '../core/pod-notify-target'
import { usePodStored } from './use-pod-stored'

const runtime = createPodAlertRuntime(AsyncStorage)

type NotifySwitch = Exclude<keyof PodNotifySettings, 'enabledAt'>

export function usePodAlerts(input: {
  facade: PodChatFacade
  presenter?: PodAlertPresenter
  bots: readonly PodNotifyBot[]
  loaded: boolean
  botId: string | null
  chatId: string | null
  itemsChatId: string | null
  settingsOpen: boolean
  target?: PodAlertTarget | null
  open: (destination: PodAlertDestination) => void
  showToast: (message: string) => void
}) {
  const { facade, presenter, botId, chatId, itemsChatId, settingsOpen, target, loaded } = input
  const { alerts, source } = facade
  const { hostId, path, state } = facade.getHost()
  const store = useMemo(() => podNotifySettings(AsyncStorage, source === 'mock'), [source])
  const saved = usePodStored<PodNotifySettings, Partial<PodNotifySettings>>(
    store,
    POD_NOTIFY_DEFAULTS,
    (prev, patch) => ({ ...prev, ...patch })
  )
  const { value: settings } = saved
  const [permission, setPermission] = useState<'idle' | 'asking' | 'denied'>('idle')
  const [diagnostics, report] = useState<PodDiagnostics>({ state: 'off', running: false })
  const view = botId ? { hostId, botId, chatId, itemsChatId } : null
  const watchPermission = settings.enabled || permission === 'denied'
  useEffect(() => {
    if (!presenter || !watchPermission) {
      return
    }
    let latest = 0
    const check = () => {
      const request = ++latest
      void presenter
        .checkPermission()
        .then((granted) => {
          if (request === latest) {
            setPermission(granted ? 'idle' : 'denied')
          }
        })
        .catch(() => {})
    }
    if (settings.enabled || settingsOpen) {
      check()
    }
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check()
      }
    })
    return () => {
      latest++
      sub.remove()
    }
  }, [watchPermission, presenter, settings.enabled, settingsOpen])

  // Detach in layout cleanup while the direct path is live, before RpcClientProvider's passive cleanup closes it.
  useLayoutEffect(() => {
    if (!presenter || !alerts) {
      return
    }
    runtime.setForeground(AppState.currentState === 'active')
    const unmount = runtime.mount({ facade, presenter, report })
    const sub = AppState.addEventListener('change', (state) =>
      runtime.setForeground(state === 'active')
    )
    return () => {
      sub.remove()
      unmount()
    }
  }, [facade, alerts, presenter])

  const resolve = useEffectEvent((tap: PodAlertTarget, signal: AbortSignal) =>
    podAlertDestination(facade, input.bots, tap, signal)
  )
  const open = useEffectEvent(input.open)
  useEffect(() => {
    if (!loaded || !target) {
      return
    }
    const stop = new AbortController()
    void resolve(target, stop.signal).then((destination) => {
      if (!stop.signal.aborted) {
        open(destination)
      }
    })
    return () => stop.abort()
  }, [facade, loaded, target])

  async function toggle(key: NotifySwitch) {
    if (!presenter || permission === 'asking') {
      return
    }
    if (key === 'enabled' && !settings.enabled) {
      setPermission('asking')
      const granted = await presenter.requestPermission().catch(() => false)
      if (!granted) {
        setPermission('denied')
        return
      }
      // Invalidate every host's baseline, including late writes from the previous opt-in.
      saved.change({ enabled: true, enabledAt: Date.now() }, 'loaded')
      setPermission('idle')
      return
    }
    if (key === 'enabled') {
      setPermission('idle')
      saved.change({ enabled: false, keepAlive: false }, 'loaded')
      void presenter.clearAll().catch(() => {})
      return
    }
    saved.change((previous) => ({ [key]: !previous[key] }), 'loaded')
  }

  async function test() {
    if (!presenter?.showTest) {
      return notifyJa.testFailure
    }
    setPermission('asking')
    try {
      if (!(await presenter.requestPermission())) {
        setPermission('denied')
        return notifyJa.testDenied
      }
      const result = await presenter.showTest()
      setPermission('idle')
      return result === 'channel-disabled' ? notifyJa.testChannelDisabled : notifyJa.testSent
    } catch {
      setPermission('idle')
      return notifyJa.testFailure
    }
  }

  return presenter
    ? {
        settings,
        path,
        connected: state === 'connected',
        diagnostics,
        test: presenter.showTest ? test : undefined,
        keepAliveSupported: !!presenter.startKeepAlive,
        permission,
        disabled: saved.status !== 'loaded' || permission === 'asking',
        toggle: (key: NotifySwitch) => void toggle(key),
        openSettings: () =>
          void presenter.openSettings().catch(() => input.showToast(notifyJa.settingsFailure)),
        retry:
          saved.status === 'failed'
            ? { label: notifyJa.retryLoad, run: saved.reload }
            : saved.saveStatus === 'failed'
              ? { label: notifyJa.retrySave, run: saved.retrySave }
              : null,
        demo: alerts?.demo ? (action: PodDemoAlert) => alerts.demo?.(action, view) : undefined
      }
    : undefined
}

export type PodNotifyControls = NonNullable<ReturnType<typeof usePodAlerts>>
