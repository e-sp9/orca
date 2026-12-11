import { useCallback, useEffect, useState } from 'react'
import { orderPodThreads } from '../core/pod-bot-list'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodThread } from '../core/pod-chat-model'
import { usePodLinkRenewal } from './use-pod-chat-data'
import { beginPodRead, usePodReadTarget } from './use-pod-read-target'

export type PodThreadChanges = {
  gone: ReadonlySet<string>
  closedTabIds: ReadonlyMap<string, number>
}

export const POD_NO_THREAD_CHANGES: PodThreadChanges = { gone: new Set(), closedTabIds: new Map() }

export function usePodThreads(
  facade: PodChatFacade,
  botId: string | null,
  changes: PodThreadChanges = POD_NO_THREAD_CHANGES
) {
  const target = usePodReadTarget(facade, botId)
  const [state, setState] = useState<{
    target: typeof target
    list: PodThread[]
    failed: boolean
    closedTabIds: PodThreadChanges['closedTabIds']
  }>()
  const reload = useCallback(() => {
    if (!target.active || !botId) {
      return
    }
    const { mine, signal } = beginPodRead(target)
    void facade
      .listThreads(botId, signal)
      .then((list) => {
        if (target.request === mine) {
          setState({
            target,
            list: orderPodThreads(list),
            failed: false,
            closedTabIds: changes.closedTabIds
          })
        }
      })
      .catch(() => {
        if (target.request === mine) {
          setState((previous) => ({
            target,
            list: previous?.target === target ? previous.list : [],
            failed: true,
            closedTabIds:
              previous?.target === target
                ? previous.closedTabIds
                : POD_NO_THREAD_CHANGES.closedTabIds
          }))
        }
      })
  }, [facade, botId, target, changes])
  useEffect(() => {
    reload()
  }, [reload])
  usePodLinkRenewal(facade, reload)
  const current = state?.target === target ? state : undefined
  // Keep a closed tab out of the open shelf until a read made after its close succeeds.
  const threads =
    current?.list.flatMap((thread) => {
      const id = thread.itemsChatId
      if (changes.gone.has(id) || changes.gone.has(thread.chatId)) {
        return []
      }
      return changes.closedTabIds.get(id) !== current.closedTabIds.get(id)
        ? [{ ...thread, tab: false }]
        : [thread]
    }) ?? []
  return {
    threads,
    loaded: state?.target === target,
    failed: state?.target === target && state.failed,
    reload
  }
}
