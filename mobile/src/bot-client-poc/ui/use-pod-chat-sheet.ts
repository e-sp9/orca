import { useLayoutEffect, useRef, useState } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodVisualMessage, PodVisualRead } from '../core/pod-chat-model'
import type { PodChatSheet } from './PodChatSheets'

export function usePodChatSheet(facade: PodChatFacade) {
  const [sheet, setSheet] = useState<PodChatSheet | null>(null)
  const sequence = useRef(0)
  const visual = sheet?.kind === 'visual' ? sheet : null
  const chatId = visual?.chatId
  const file = visual?.visual.file
  const visualId = visual?.visual.id
  const request = visual?.request

  useLayoutEffect(() => {
    if (chatId === undefined || file === undefined) {
      return
    }
    const controller = new AbortController()
    void facade
      .readVisual(chatId, file, controller.signal)
      .catch((): PodVisualRead => ({ kind: 'unavailable', reason: 'unreachable' }))
      .then((read) => {
        if (!controller.signal.aborted) {
          setSheet((current) =>
            current?.kind === 'visual' &&
            current.visual.id === visualId &&
            current.request === request
              ? { ...current, read }
              : current
          )
        }
      })
    return () => controller.abort()
  }, [facade, chatId, file, visualId, request])

  const openVisual = (chat: string, message: PodVisualMessage) => {
    const next = ++sequence.current
    setSheet({ kind: 'visual', chatId: chat, visual: message, request: next, read: null })
  }
  return { sheet, setSheet, openVisual }
}
