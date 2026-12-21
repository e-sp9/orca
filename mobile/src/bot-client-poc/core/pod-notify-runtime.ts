import type { PodChatFacade } from './pod-chat-facade'
import type {
  PodAlertPresenter,
  PodDiagnostics,
  PodSubscription,
  PodKeepAlive
} from './pod-notify-model'
import {
  POD_NOTIFY_DEFAULTS,
  podNotifySettings,
  podNotifyWatermark,
  type PodNotifySettings
} from './pod-notify-settings'
import { subscribePodHost } from './pod-notify-subscription'
import type { PodKeyValueStorage } from './pod-stored'
import { storedEntry } from './pod-stored-entry'

const RECONNECT_LIMIT_MS = 15 * 60_000

type Screen = {
  facade: PodChatFacade
  presenter: PodAlertPresenter
  report?: (value: PodDiagnostics) => void
}

export function createPodAlertRuntime(storage: PodKeyValueStorage) {
  // Sabo selects one host. A new screen takes over the subscription, including any pending save.
  let session: ReturnType<typeof attach> | undefined
  let flushed = Promise.resolve()
  let foreground = false
  let activation = 0

  function attach(screen: Screen) {
    const { presenter, facade } = screen
    const { hostId } = facade.getHost()
    const saved = storedEntry(
      podNotifySettings(storage, facade.source === 'mock'),
      POD_NOTIFY_DEFAULTS,
      (value, patch: Partial<PodNotifySettings>) => ({ ...value, ...patch })
    )
    let mounted = true
    let closed = false
    let transport = facade
    let release: (() => void) | undefined
    let service: PodKeepAlive | undefined
    let deferredAt: number | undefined
    let deadline: ReturnType<typeof setTimeout> | undefined
    let stream: ReturnType<typeof subscribePodHost> | undefined
    let unwatch = transport.subscribeHost(sync)
    let unsubscribe: (() => void) | undefined

    let subscription: PodSubscription = { state: 'off' }
    let running = false
    let displayed: PodSubscription['state'] | undefined
    let reported: PodDiagnostics | undefined

    function report() {
      if (closed) {
        return
      }
      const { state, error } = subscription
      const effective =
        state === 'subscribed' && transport.getHost().state !== 'connected' ? 'retrying' : state
      if (service && displayed !== effective) {
        service.setStatus(effective)
        displayed = effective
      }
      if (
        mounted &&
        screen.report &&
        (reported?.state !== effective || reported.error !== error || reported.running !== running)
      ) {
        reported = { state: effective, error, running }
        screen.report(reported)
      }
    }

    function closeStream() {
      if (stream) {
        const done = stream.close()
        flushed = Promise.all([flushed, done]).then(() => {})
        stream = undefined
        subscription = { state: 'off' }
      }
    }
    function stopService() {
      clearTimeout(deadline)
      deadline = undefined
      service?.stop()
      service = undefined
      running = false
      displayed = undefined
    }
    function close() {
      if (closed) {
        return
      }
      closed = true
      if (session?.screen === screen) {
        session = undefined
      }
      unsubscribe?.()
      unwatch()
      closeStream()
      release?.()
      stopService()
    }
    function sync() {
      if (closed) {
        return
      }
      const settings = saved.snapshot.value
      const host = transport.getHost()
      const direct = host.path === 'direct' && host.hostId === hostId
      if (!settings.enabled || !settings.keepAlive || !direct || host.state === 'disconnected') {
        stopService()
      } else if (host.state === 'connecting') {
        if (service && deadline === undefined) {
          deadline = setTimeout(() => {
            stopService()
            report()
            if (!mounted) {
              close()
            }
          }, RECONNECT_LIMIT_MS)
        }
      } else if (service && deadline !== undefined) {
        clearTimeout(deadline)
        deadline = undefined
      } else if (!service && mounted && foreground && deferredAt !== activation) {
        const attempt = activation
        service = presenter.startKeepAlive?.(
          (reason) => {
            stopService()
            if (reason === 'deferred') {
              deferredAt = attempt
              sync()
            } else {
              saved.change({ keepAlive: false }, 'loaded')
            }
          },
          () => {
            running = true
            report()
          }
        )
      }
      if (!mounted && !service) {
        close()
        return
      }
      if (!settings.enabled) {
        closeStream()
      } else if (!stream && transport.alerts) {
        const mark = podNotifyWatermark(storage, hostId, settings.enabledAt)
        const previous = flushed
        subscription = { state: 'connecting' }
        stream = subscribePodHost(
          transport,
          transport.alerts,
          {
            load: () => previous.then(mark.load),
            save: mark.save
          },
          presenter,
          () => saved.snapshot.value,
          (value) => {
            subscription = value
            report()
          }
        )
      }
      report()
    }
    unsubscribe = saved.subscribe(sync)
    return {
      screen,
      close,
      resume() {
        sync()
        stream?.resume()
      },
      detach() {
        mounted = false
        if (!service || foreground) {
          close()
          return
        }
        if (facade.source === 'mock') {
          return
        }
        // RpcClientProvider closes all its clients when the Activity unmounts.
        let direct
        try {
          direct = facade.openDirectAlerts?.()
        } catch {
          close()
          return
        }
        if (!direct) {
          close()
          return
        }
        unwatch()
        closeStream()
        transport = direct.facade
        release = direct.release
        unwatch = transport.subscribeHost(sync)
        sync()
      }
    }
  }
  return {
    mount(screen: Screen) {
      session?.close()
      const current = attach(screen)
      session = current
      return () => {
        if (session === current) {
          current.detach()
        }
      }
    },
    setForeground(active: boolean) {
      foreground = active
      if (active) {
        activation++
        session?.resume()
      }
    }
  }
}
