import { useMemo, useLayoutEffect, useRef, useState } from 'react'
import { createPodImageCache } from '../core/pod-image-cache'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodVisualMessage, PodVisualRead } from '../core/pod-chat-model'
import type { PodChatSheet } from './PodChatSheets'

export function usePodImageLoader(
  facade: PodChatFacade,
  workspaceId: string | null,
  chatId: string | null
) {
  const hostId = facade.getHost().hostId
  const bind = useMemo(() => createPodImageCache(hostId), [hostId])
  return useMemo(() => bind(facade, workspaceId, chatId), [bind, facade, workspaceId, chatId])
}

export function usePodChatSheet(facade: PodChatFacade) {
  const [sheet, setSheet] = useState<PodChatSheet | null>(null)
  const sequence = useRef(0)
  const visual = sheet?.kind === 'visual' ? sheet : null
  const chatId = visual?.chatId
  const file = visual?.visual.file
  const visualId = visual?.visual.id
  const itemVisual = !!visual?.visual.itemHeading && !visual.visual.source
  const request = visual?.request
  const source = visual?.visual.source
  const workspaceId = visual?.workspaceId

  useLayoutEffect(() => {
    if (chatId === undefined || file === undefined) {
      return
    }
    const controller = new AbortController()
    void facade
      .readVisual(chatId, file, controller.signal, source, workspaceId)
      .catch((): PodVisualRead => ({ kind: 'unavailable', reason: 'unreachable' }))
      .then((read) => {
        if (!controller.signal.aborted) {
          setSheet((current) =>
            current?.kind === 'visual' &&
            current.visual.id === visualId &&
            current.request === request
              ? {
                  ...current,
                  read:
                    itemVisual && read.kind === 'unavailable' && read.reason === 'refused'
                      ? { kind: 'unavailable', reason: 'session' }
                      : read
                }
              : current
          )
        }
      })
    return () => controller.abort()
  }, [facade, chatId, file, visualId, request, source, workspaceId, itemVisual])

  const openVisual = (
    chat: string,
    message: PodVisualMessage,
    workspaceId: string | null = null
  ) => {
    const next = ++sequence.current
    setSheet({
      kind: 'visual',
      workspaceId,
      chatId: chat,
      visual: message,
      request: next,
      read: null
    })
  }
  return { sheet, setSheet, openVisual }
}
