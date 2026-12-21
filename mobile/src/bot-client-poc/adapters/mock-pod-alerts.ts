import type { PodHostLink } from '../core/pod-chat-model'
import { notifyJa } from '../locales/pod-notify-ja'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { botItemPaneKey } from '../../../../src/shared/bots/bot-notification-pane-keys'
import type { PodAlertEvent, PodAlertFrame, PodAlertSource } from '../core/pod-notify-model'

export function mockPodAlertHost(now: () => number, enabled = false, conn?: string) {
  const listeners = new Set<() => void>()
  let host: PodHostLink = {
    hostId: 'mock',
    name: 'demo-desktop',
    path: enabled ? 'direct' : 'mock',
    state:
      conn === 'disconnected' || conn === 'auth-failed'
        ? 'disconnected'
        : conn === 'connecting' || conn === 'reconnecting' || conn === 'timeout'
          ? 'connecting'
          : 'connected',
    ...(conn === 'reconnecting' || conn === 'auth-failed' ? { connectionDetail: conn } : {})
  }
  return {
    alerts: enabled
      ? mockPodAlerts(now, (path) => {
          host = { ...host, path }
          listeners.forEach((listen) => listen())
        })
      : undefined,
    getHost: () => host,
    reconnect() {
      host = { ...host, state: 'connected', connectionDetail: undefined }
      listeners.forEach((listen) => listen())
    },
    subscribeHost(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

function mockPodAlerts(
  now: () => number,
  route: (path: 'direct' | 'relay') => void
): PodAlertSource {
  const epoch = `demo-${now()}`
  const history: PodAlertEvent[] = []
  const listeners = new Set<(frame: PodAlertFrame) => void>()
  const ready = { type: 'ready', epoch, subscriptionId: 'demo' } as const
  const publish = (frame: PodAlertFrame) => listeners.forEach((listener) => listener(frame))
  let seq = 0
  return {
    subscribe(listener, status) {
      status?.({ state: 'subscribed' })
      listeners.add(listener)
      listener(ready)
      return () => listeners.delete(listener)
    },
    async missed(since) {
      return {
        epoch,
        notifications: history.filter(
          (event) => epoch !== since.epoch || event.notificationSeq > since.seq
        )
      }
    },
    demo(action, view) {
      if (action === 'direct' || action === 'relay') {
        route(action)
        return
      }
      if (action === 'delayed') {
        setTimeout(() => {
          this.demo?.('reply', null)
          this.demo?.('item', null)
        }, 12_000)
        return
      }
      const itemId = 'bot-item-ask:demo-item-12:e41'
      const next = () => ({ notificationEpoch: epoch, notificationSeq: ++seq })
      const add = (event: PodAlertEvent) => {
        history.push(event)
        if (action !== 'catchup') {
          publish(event)
        }
      }
      if (action === 'dismiss') {
        add({ type: 'dismiss', ...next(), notificationId: itemId })
        return
      }
      const botId = action === 'current' ? view?.botId : 'release'
      const chatId = action === 'current' ? view?.chatId : 'release:notes'
      if (!botId || !chatId) {
        return
      }
      const base = {
        type: 'notification',
        worktreeId: `ws-${botId}`,
        desktopAway: true,
        emittedAt: now()
      } as const
      if (action === 'item') {
        add({
          ...base,
          ...next(),
          source: 'plugin',
          notificationId: itemId,
          paneKey: botItemPaneKey('demo-item-12'),
          title: notifyJa.demo.question,
          body: notifyJa.demo.migration
        })
        return
      }
      const count = action === 'catchup' ? 5 : 1
      for (let i = 1; i <= count; i++) {
        add({
          ...base,
          ...next(),
          source: 'agent-task-complete',
          agentState: 'done',
          notificationId: action === 'catchup' ? `missed-${i}` : chatId,
          paneKey: chatPaneKey(chatId),
          title: action === 'current' ? notifyJa.demo.viewing : 'Release Manager',
          body: action === 'catchup' ? notifyJa.demo.missed(i) : notifyJa.demo.updated
        })
      }
      if (action === 'catchup') {
        publish(ready)
      }
    }
  }
}
