import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podThreadShelf, type PodThreadShelf } from '../core/pod-thread-shelves'
import type { PodChatAppProps } from './PodChatApp'
import type { PodChatSheet } from './PodChatSheets'
import type { PodFocusTarget } from './PodOverlay'
import type { PodShowToast } from './PodToast'
import type { PodBotsRead } from './use-pod-bots'
import type { usePodChatThreads } from './use-pod-chat-threads'
import type { PodChatTidy } from './use-pod-chat-tidy'
import type { usePodChatOverlays } from './use-pod-chat-overlays'
import type { usePodChatReads } from './use-pod-chat-reads'
import { usePodNeedsElsewhere } from './use-pod-needs-elsewhere'
import { usePodAlerts } from './use-pod-alerts'

export function usePodChatNavigation(
  props: PodChatAppProps & { facade: PodChatFacade },
  state: {
    botList: PodBotsRead
    bot: PodBot | null
    visible: boolean
    threadState: ReturnType<typeof usePodChatThreads>
    reads: ReturnType<typeof usePodChatReads>
    overlays: ReturnType<typeof usePodChatOverlays>
    tidy: PodChatTidy
    showToast: PodShowToast
  },
  showBot: (botId: string) => void,
  resetSearch: () => void,
  backToList: () => void
) {
  const { facade } = props
  const { botList, bot, threadState, reads, overlays, tidy, showToast } = state
  const { bots, reload: reloadBots } = botList
  const { chatId, pickChoice, addCreated } = threadState
  const { reload: reloadThreads } = threadState.history
  const { setSheet, openProfile, prepareSheet, closeMenu } = overlays
  const selectedBotId = bot?.id ?? null

  const selectBot = (botId: string, picked?: Pick<PodThread, 'chatId' | 'itemsChatId'>) => {
    const home = bots.find((each) => each.id === botId)?.homeChatId
    void props.presenter
      ?.clearView({
        hostId: facade.getHost().hostId,
        botId,
        chatId: picked?.chatId ?? home ?? null,
        itemsChatId: picked?.itemsChatId ?? null
      })
      .catch(() => {})
    showBot(botId)
  }
  const elsewhere = usePodNeedsElsewhere({
    facade,
    selectedBotId,
    reads,
    tidy,
    threadState,
    sheet: overlays.sheet,
    setSheet,
    showToast,
    selectBot: showBot,
    refresh: () => {
      botList.reloadLive(selectedBotId)
      reloadThreads()
      reads.reloadItems()
    }
  })
  const onElsewhere = (botId: string) => {
    if (botId !== selectedBotId) {
      showBot(botId)
    }
    setSheet({ kind: 'needs-elsewhere', botId })
  }
  const onCreated = (botId: string, created: string) => {
    reloadBots()
    showBot(botId)
    addCreated(botId, created)
    // Made here: it stays open as this phone's tab until it is closed, hidden or deleted.
    tidy.marks.keep(botId, [created])
    setSheet(null)
    tidy.close()
  }
  const showThreads = (botId: string, origin?: PodFocusTarget) => {
    if (origin !== undefined) {
      prepareSheet(origin)
    }
    if (botId === selectedBotId) {
      reloadThreads()
      reads.reloadNeedsByChat()
    }
    setSheet({ kind: 'threads', botId })
  }
  const openThreads = (origin: PodFocusTarget) => bot && showThreads(bot.id, origin)
  const refresh = () => {
    botList.retry()
    reloadThreads()
    reads.retryItems()
    // A chat that failed to open opens again; a live one keeps its stream.
    if (reads.transcriptError) {
      reads.reloadTranscript()
    }
  }
  const openSheet = (next: PodChatSheet, origin: PodFocusTarget) => {
    prepareSheet(origin)
    setSheet(next)
  }
  const openBotProfile = (botId: string) => {
    showBot(botId)
    setSheet(null)
    openProfile(botId, overlays.sheetOrigin.current)
  }

  /** Opens a chat. One from the history or the hidden ones becomes an open tab on this phone. */
  const pickThread = (botId: string, picked: PodThread, shelf: PodThreadShelf = 'open') => {
    tidy.markPicked(botId, picked, shelf)
    selectBot(botId, picked)
    pickChoice(botId, picked)
    setSheet(null)
  }
  const notifications = usePodAlerts({
    facade,
    presenter: props.presenter,
    bots,
    loaded: botList.loaded,
    botId: state.visible ? selectedBotId : null,
    chatId,
    itemsChatId: threadState.itemsChatId,
    settingsOpen: overlays.sheet?.kind === 'host',
    target: props.alertTarget,
    showToast,
    open(destination) {
      tidy.close()
      setSheet(null)
      resetSearch()
      if (destination.kind === 'list') {
        closeMenu()
        backToList()
      } else {
        if (destination.thread) {
          const shelf = podThreadShelf(
            destination.thread,
            destination.botId === selectedBotId ? reads.counts : null,
            tidy.marksOf(destination.botId)
          )
          pickThread(destination.botId, destination.thread, shelf)
        } else {
          selectBot(destination.botId)
          if (destination.itemUid) {
            reads.reloadNeedsByChat()
            setSheet({
              kind: 'needs-elsewhere',
              botId: destination.botId,
              itemUid: destination.itemUid
            })
          }
        }
        reads.reloadItems()
        reloadThreads()
      }
      if (destination.notice) {
        showToast(destination.notice)
      }
      props.onAlertHandled?.()
    }
  })

  return {
    selectBot,
    elsewhere,
    onElsewhere,
    pickThread,
    onCreated,
    showThreads,
    openThreads,
    openSheet,
    openBotProfile,
    refresh,
    notifications
  }
}
