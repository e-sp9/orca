import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodHostLink } from '../core/pod-chat-model'

import { structuredSessionOperationId } from '../../session/native-chat/agent-session/structured-session-operation-id'
import { CONNECT_TIMEOUT_MS } from '../adapters/pod-read-options'
import type { createRpcPodChat } from '../adapters/rpc-pod-chat'

type LiveHost = ReturnType<typeof createRpcPodChat> & Pick<PodChatFacade, 'openDirectAlerts'>
type Attachment = (live: LiveHost) => (() => void) | undefined

function hostSession(hostId: string | undefined) {
  let current: LiveHost | null = null
  let previous: PodHostLink | undefined
  let offset = 0
  let retry: (() => void) | undefined
  const listeners = new Set<() => void>()
  const pendingReads = new Set<() => void>()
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
  async function read<T>(
    signal: AbortSignal | undefined,
    request: (source: LiveHost) => Promise<T>
  ) {
    if (!current) {
      await waitForReplacement(signal)
    }
    return request(live())
  }
  function waitForReplacement(signal?: AbortSignal): Promise<void> {
    if (!retry || signal?.aborted) {
      return Promise.reject(new Error('Read cancelled'))
    }
    return new Promise((resolve, reject) => {
      const cancel = () => finish('Read cancelled')
      const timer = setTimeout(() => finish('Timed out while connecting'), CONNECT_TIMEOUT_MS)
      const unsubscribe = subscribe(() => {
        const link = current?.getHost()
        if (link?.state === 'connected' || link?.connectionDetail === 'auth-failed') {
          finish()
        }
      })
      signal?.addEventListener('abort', cancel)
      pendingReads.add(cancel)
      function finish(error?: string) {
        clearTimeout(timer)
        unsubscribe()
        signal?.removeEventListener('abort', cancel)
        pendingReads.delete(cancel)
        if (error) {
          reject(new Error(error))
        } else {
          resolve()
        }
      }
    })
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
    botCards: {
      webhook: async (botId, hookId, copy) => {
        const host = current
        if (!host) {
          return { status: 'offline' }
        }
        return host.botCards.webhook(
          botId,
          hookId,
          copy && { ...copy, wanted: () => host === current && copy.wanted() }
        )
      },
      create: async (offer, agent, wanted) => {
        const host = live()
        return host.botCards.create(offer, agent, () => host === current && wanted())
      }
    },
    alerts: {
      subscribe: (listener, status) => follow((next) => next.alerts.subscribe(listener, status)),
      missed: (since, signal) => read(signal, (source) => source.alerts.missed(since, signal))
    },
    subscribeBotChanges: (...args) => follow((next) => next.subscribeBotChanges(...args)),
    subscribeUsage: (listener) => follow((next) => next.subscribeUsage(listener)),
    openTranscript: (...args) => follow((next) => next.openTranscript(...args)),
    listBots: (signal, options) =>
      read(signal, async (source) => {
        const bots = await source.listBots(signal, options)
        if (source !== current) {
          throw new Error('Host changed')
        }
        return bots
      }),
    listThreads: (botId, signal) => read(signal, (source) => source.listThreads(botId, signal)),
    listNeedsYou: (botId, staleDays, signal) =>
      read(signal, (source) => source.listNeedsYou(botId, staleDays, signal)),
    listItemAsks: (botId, chatId, signal, onMedia) =>
      read(signal, (source) => source.listItemAsks(botId, chatId, signal, onMedia)),
    readBotAvatar: async (...args) => current?.readBotAvatar(...args),
    readImage: (...args) => read(args[2], (source) => source.readImage(...args)).catch(() => null),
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
      retry = undefined
      pendingReads.forEach((cancel) => cancel())
    }
  }
}

export function usePodHostFacade(
  hostId: string | undefined,
  live: LiveHost | null,
  reconnect: () => void
) {
  const session = useMemo(() => hostSession(hostId), [hostId])
  useLayoutEffect(() => session.bind(live, reconnect), [session, live, reconnect])
  // Child layout cleanup needs the live client to hand alerts off before passive disposal.
  useEffect(() => () => session.dispose(), [session])
  return useSyncExternalStore(session.subscribe, session.snapshot)
}
