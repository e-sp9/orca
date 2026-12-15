import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodHostLink } from '../core/pod-chat-model'

import { structuredSessionOperationId } from '../../session/native-chat/agent-session/structured-session-operation-id'
import type { createRpcPodChat } from '../adapters/rpc-pod-chat'

type LiveHost = ReturnType<typeof createRpcPodChat> & Pick<PodChatFacade, 'openDirectAlerts'>
type Attachment = (live: LiveHost) => (() => void) | undefined

function hostSession(hostId: string | undefined) {
  let current: LiveHost | null = null
  let previous: PodHostLink | undefined
  let offset = 0
  let retry: (() => void) | undefined
  const listeners = new Set<() => void>()
  const streams = new Set<() => void>()
  const notify = () => listeners.forEach((listener) => listener())
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function follow(attach: Attachment) {
    let stop: (() => void) | undefined
    const bind = () => {
      stop?.()
      stop = current ? attach(current) : undefined
    }
    streams.add(bind)
    bind()
    return () => {
      streams.delete(bind)
      stop?.()
    }
  }
  function live() {
    if (!current) {
      throw new Error('Host reconnecting')
    }
    return current
  }
  function getHost(): PodHostLink {
    if (!current) {
      return {
        hostId: hostId ?? '',
        name: previous?.name ?? '',
        path: 'unknown',
        state: 'connecting',
        connectionDetail: 'reconnecting',
        epoch: offset
      }
    }
    const link = current.getHost()
    return { ...link, epoch: offset + (link.epoch ?? 0) }
  }
  const offline = { status: 'failed', reason: 'offline' } as const
  const facade: PodChatFacade = {
    source: 'rpc',
    getHost,
    subscribeHost: subscribe,
    reconnect: () => retry?.(),
    openDirectAlerts: () => current?.openDirectAlerts?.() ?? null,
    alerts: {
      subscribe: (listener) => follow((next) => next.alerts.subscribe(listener)),
      missed: async (...args) => live().alerts.missed(...args)
    },
    subscribeBotChanges: (...args) => follow((next) => next.subscribeBotChanges(...args)),
    subscribeUsage: (listener) => follow((next) => next.subscribeUsage(listener)),
    openTranscript: (...args) => follow((next) => next.openTranscript(...args)),
    async listBots(...args) {
      const source = live()
      const bots = await source.listBots(...args)
      if (source !== current) {
        throw new Error('Host changed')
      }
      return bots
    },
    listThreads: async (...args) => live().listThreads(...args),
    listNeedsYouByChat: async (...args) => live().listNeedsYouByChat(...args),
    listItemAsks: async (...args) => live().listItemAsks(...args),
    readBotAvatar: async (...args) => current?.readBotAvatar(...args),
    readImage: async (...args) => current?.readImage(...args) ?? null,
    readVisual: async (...args) =>
      current?.readVisual(...args) ?? { kind: 'unavailable', reason: 'unreachable' },
    threadDeletion: () => current?.threadDeletion() ?? 'offline',
    startThread: async (botId) => live().startThread(botId),
    deleteThread: async (id) => live().deleteThread(id),
    closeThreadTab: async (id) => live().closeThreadTab(id),
    newSendOperationId: structuredSessionOperationId,
    send: async (...args) => live().send(...args),
    uploadImage: async (...args) => live().uploadImage(...args),
    answer: async (...args) => live().answer(...args),
    refreshUsage: async () => current?.refreshUsage() ?? offline,
    readStaleUsage: () => current?.readStaleUsage(),
    switchUsageAccount: async (...args) => current?.switchUsageAccount(...args) ?? offline
  }
  let stopHost: (() => void) | undefined
  return {
    subscribe,
    snapshot: () => (current || previous ? facade : null),
    bind(next: LiveHost | null, reconnect: () => void) {
      retry = reconnect
      if (current === next) {
        return
      }
      if (current) {
        previous = getHost()
        offset = (previous.epoch ?? 0) + 1
      }
      stopHost?.()
      current = next
      stopHost = next?.subscribeHost(notify)
      streams.forEach((bind) => bind())
      notify()
    },
    dispose() {
      stopHost?.()
      stopHost = undefined
      current = null
    }
  }
}

export function usePodHostFacade(
  hostId: string | undefined,
  live: LiveHost | null,
  reconnect: () => void
) {
  const session = useMemo(() => hostSession(hostId), [hostId])
  useLayoutEffect(() => () => session.dispose(), [session])
  useLayoutEffect(() => session.bind(live, reconnect), [session, live, reconnect])
  return useSyncExternalStore(session.subscribe, session.snapshot)
}
