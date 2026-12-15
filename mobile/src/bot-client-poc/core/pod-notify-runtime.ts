import type { PodChatFacade } from './pod-chat-facade'
import type { PodAlertPresenter, PodAlertView, PodKeepAlive } from './pod-notify-model'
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
  view: PodAlertView | null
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

    function closeStream() {
      if (stream) {
        const done = stream.close()
        flushed = Promise.all([flushed, done]).then(() => {})
        stream = undefined
      }
    }
    function stopService() {
      clearTimeout(deadline)
      deadline = undefined
      service?.stop()
      service = undefined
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
          service.setReconnecting(true)
          deadline = setTimeout(() => {
            stopService()
            if (!mounted) {
              close()
            }
          }, RECONNECT_LIMIT_MS)
        }
      } else if (service && deadline !== undefined) {
        clearTimeout(deadline)
        deadline = undefined
        service.setReconnecting(false)
      } else if (!service && mounted && foreground && deferredAt !== activation) {
        const attempt = activation
        service = presenter.startKeepAlive?.((reason) => {
          stopService()
          if (reason === 'deferred') {
            deferredAt = attempt
            sync()
          } else {
            saved.change({ keepAlive: false }, 'loaded')
          }
        })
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
        stream = subscribePodHost(
          transport,
          transport.alerts,
          {
            load: () => previous.then(mark.load),
            save: mark.save
          },
          presenter,
          () => ({
            settings: saved.snapshot.value,
            view: foreground && mounted ? screen.view : null
          })
        )
      }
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
        screen.view = null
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
    },
    setView(facade: PodChatFacade, view: PodAlertView | null) {
      if (session?.screen.facade === facade) {
        session.screen.view = view
      }
    }
  }
}
