import { useCallback, useEffect, useState, useRef } from 'react'
import { nextPodSequence } from '../core/pod-answer-state'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodItemAskMessage } from '../core/pod-chat-model'
import { podElsewherePreview, podNeedsElsewhere } from '../core/pod-needs-elsewhere'
import { podQuickThreads } from '../core/pod-thread-switch'
import { needsJa } from '../locales/pod-needs-ja'
import type { PodChatSheet } from './PodChatSheets'
import type { PodShowToast, PodToastAction } from './PodToast'
import { usePodCardAnswers } from './use-pod-card-answers'
import type { usePodChatReads } from './use-pod-chat-reads'
import type { usePodChatThreads } from './use-pod-chat-threads'
import type { PodChatTidy } from './use-pod-chat-tidy'
import { beginPodRead, usePodReadTarget } from './use-pod-read-target'

type Details = { botId: string; messages: PodItemAskMessage[]; startedSeq: number; allItems: true }

export function usePodNeedsElsewhere(input: {
  facade: PodChatFacade
  selectedBotId: string | null
  reads: ReturnType<typeof usePodChatReads>
  tidy: PodChatTidy
  threadState: ReturnType<typeof usePodChatThreads>
  sheet: PodChatSheet | null
  setSheet: (sheet: PodChatSheet | null) => void
  showToast: PodShowToast
  selectBot: (botId: string) => void
  refresh: () => void
}) {
  const {
    facade,
    selectedBotId: botId,
    reads,
    tidy,
    threadState,
    sheet,
    setSheet,
    showToast,
    selectBot
  } = input
  const { thread, itemsChatId } = threadState
  const { rows, counts } = reads
  const { shelves, threadsRead } = tidy
  const { entries, count } = podNeedsElsewhere({
    rows: rows ?? [],
    tabs: podQuickThreads(shelves.open, thread, counts),
    shelves,
    currentItemsChatId: itemsChatId,
    gone: tidy.changesOf(botId).gone,
    threadsRead
  })
  const open = sheet?.kind === 'needs-elsewhere' && sheet.botId === botId
  const target = usePodReadTarget(facade, open ? botId : null)
  const [cache, setCache] = useState<Details | null>(null)
  const [failed, setFailed] = useState(false)
  const read = cache?.botId === botId ? cache : null
  const reload = useCallback(() => {
    if (!open || !botId || !target.active) {
      return
    }
    const { mine, signal } = beginPodRead(target)
    const startedSeq = nextPodSequence()
    void facade
      .listItemAsks(botId, null, signal)
      .then((messages) => {
        if (mine !== target.request) {
          return
        }
        setCache({ botId, messages, startedSeq, allItems: true })
        setFailed(false)
      })
      .catch(() => {
        if (mine === target.request) {
          setFailed(true)
        }
      })
  }, [botId, facade, open, target])
  useEffect(() => {
    reload()
  }, [reload, rows])
  const lastAction = useRef<PodToastAction | undefined>(undefined)
  const { answers, answer } = usePodCardAnswers({
    facade,
    scope: JSON.stringify(['elsewhere', botId]),
    chatId: null,
    itemsRead: read,
    onRejected: reads.reloadNeedsByChat,
    onAnswered: (prompt, unknown) => {
      reads.reloadNeedsByChat()
      input.refresh()
      if (unknown || !botId || !open || prompt.kind !== 'item-ask') {
        return
      }
      const entry = entries.find((e) => e.kind === 'item' && e.row.itemUid === prompt.itemUid)
      const home = entry?.kind === 'item' && entry.landsInHome
      const action =
        home && !thread?.home
          ? {
              label: needsJa.openHome,
              onPress: () => {
                setSheet(null)
                selectBot(botId)
              }
            }
          : undefined
      lastAction.current = count === 1 ? action : undefined
      showToast(home ? needsJa.sentHome : needsJa.sent, action)
    }
  })
  const empty = open && !count && reads.countsReady && threadsRead
  useEffect(() => {
    if (empty) {
      setSheet(null)
      showToast(needsJa.done, lastAction.current)
    }
    if (!open || empty) {
      lastAction.current = undefined
    }
  }, [empty, open, setSheet, showToast])
  const link =
    botId && count
      ? {
          count,
          preview: podElsewherePreview(entries[0]),
          onPress: () => setSheet({ kind: 'needs-elsewhere', botId })
        }
      : undefined
  return { entries, link, read, failed, reload, answers, answer }
}
export type PodElsewhereData = ReturnType<typeof usePodNeedsElsewhere>
