import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import type { PodBotsRead } from './use-pod-bots'
import { usePodItemAsks, usePodTranscript } from './use-pod-chat-data'
import { usePodLiveRefresh } from './use-pod-live-refresh'
import { usePodNeedsYou } from './use-pod-needs-you'
import { usePodSpeechChat } from './use-pod-speech-chat'

export function usePodChatReads({
  facade,
  selectedBotId,
  chatId,
  itemsChatId,
  bot,
  botList,
  reloadThreads,
  connected,
  chatOnScreen
}: {
  facade: PodChatFacade
  selectedBotId: string | null
  chatId: string | null
  itemsChatId: string | null
  bot: PodBot | null
  botList: Pick<PodBotsRead, 'bots' | 'reloadLive' | 'refreshBots'>
  /** The open bot's chats. */
  reloadThreads: (canRead: () => boolean) => void
  connected: boolean
  /** The open chat is on screen (not the list alone): hands-free reads its new replies. */
  chatOnScreen: boolean
}) {
  const { bots } = botList
  // What the host announces besides the open chat: a worker starting or settling once the bot's
  // turn is over, a reply in another chat.
  usePodLiveRefresh({
    facade,
    connected,
    selectedBotId,
    readAll: (canRead) => {
      botList.reloadLive(selectedBotId, canRead)
      reloadThreads(canRead)
    },
    readBots: botList.refreshBots,
    readSelected: reloadThreads
  })
  const {
    transcript,
    read: transcriptRead,
    error: transcriptError,
    reload: reloadTranscript
  } = usePodTranscript(facade, selectedBotId, chatId)
  usePodSpeechChat(chatOnScreen ? chatId : null, { transcript, transcriptRead })
  const {
    itemAsks,
    itemMedia,
    read: itemsRead,
    reload: reloadItems,
    retry: retryItems
  } = usePodItemAsks(facade, selectedBotId, chatId, itemsChatId)
  const { rows, counts, countsReady, otherChats, needsElsewhere, reloadNeedsByChat } =
    usePodNeedsYou({
      facade,
      bot,
      bots,
      chatId,
      itemsChatId,
      connected,
      reloadItems
    })
  return {
    transcript,
    transcriptRead,
    transcriptError,
    reloadTranscript,
    itemAsks,
    itemMedia,
    itemsRead,
    reloadItems,
    retryItems,
    rows,
    counts,
    countsReady,
    otherChats,
    needsElsewhere,
    reloadNeedsByChat
  }
}
