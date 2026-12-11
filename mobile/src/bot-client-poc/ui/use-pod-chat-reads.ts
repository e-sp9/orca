import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import { usePodItemAsks, usePodTranscript } from './use-pod-chat-data'
import { usePodNeedsYou } from './use-pod-needs-you'

export function usePodChatReads({
  facade,
  selectedBotId,
  chatId,
  itemsChatId,
  bot,
  bots,
  connected
}: {
  facade: PodChatFacade
  selectedBotId: string | null
  chatId: string | null
  itemsChatId: string | null
  bot: PodBot | null
  bots: readonly PodBot[]
  connected: boolean
}) {
  const {
    transcript,
    read: transcriptRead,
    error: transcriptError,
    reload: reloadTranscript
  } = usePodTranscript(facade, selectedBotId, chatId)
  const {
    itemAsks,
    read: itemsRead,
    reload: reloadItems,
    retry: retryItems
  } = usePodItemAsks(facade, selectedBotId, chatId, itemsChatId)
  const { counts, countsReady, otherChats, needsElsewhere, reloadNeedsByChat } = usePodNeedsYou({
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
    itemsRead,
    reloadItems,
    retryItems,
    counts,
    countsReady,
    otherChats,
    needsElsewhere,
    reloadNeedsByChat
  }
}
