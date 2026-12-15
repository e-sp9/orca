// Tidying a bot's chats from its tidy-up sheet: close a tab, hide on this phone (and bring back),
// hide a pile of old history at once, or delete on the host. Whatever leaves the lists leaves them
// in the same update that moves the screen to Home when it was the chat shown; hiding says so in a
// toast that can undo it.
import { threadsJa } from '../locales/pod-threads-ja'
import { useRef } from 'react'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodThread, PodThreadDeleteRefusal, PodThreadDeletion } from '../core/pod-chat-model'
import type { PodShowToast } from './PodToast'
import type { PodChatMarksState } from './use-pod-chat-marks'
import type { PodThreadRemoval } from './use-pod-chat-threads'

const REFUSAL_TEXT: Record<PodThreadDeleteRefusal, string> = {
  workers: 'このチャットの結果を待っている作業があるため、まだ削除できません',
  group: 'グループルームで使われているチャットは削除できません',
  home: 'Home チャットは削除できません',
  'not-found': 'このチャットはすでに削除されています',
  unavailable: '接続先でこのチャットを削除できませんでした'
}

const DELETE_FAILED = 'チャットを削除できませんでした。接続を確かめてから、もう一度お試しください'

export function podThreadDeleteRefusalText(reason: PodThreadDeleteRefusal): string {
  return REFUSAL_TEXT[reason]
}

export function usePodThreadActions(input: {
  facade: PodChatFacade
  marks: PodChatMarksState
  removeThread: (botId: string, thread: PodThread, how: PodThreadRemoval) => void
  forgetThread: (botId: string, itemsChatId: string) => void
  deleteAvailability: PodThreadDeletion | null
  reloadBots: () => void
  showToast: PodShowToast
  /** Closes the tidy-up sheet once its chat left the lists. */
  onDone: () => void
}) {
  const { facade, marks, removeThread, showToast, onDone } = input
  const closing = useRef(false)

  const hideMany = (botId: string, threads: readonly PodThread[]) => {
    const ids = threads.map((thread) => thread.itemsChatId)
    const kept = marks.kept.get(botId) ?? []
    const wereKept = ids.filter((id) => kept.includes(id))
    marks.hide(botId, ids)
    for (const thread of threads) {
      removeThread(botId, thread, 'hidden')
    }
    showToast(threads.length === 1 ? threadsJa.hidden : threadsJa.hiddenCount(threads.length), {
      label: threadsJa.undo,
      onPress: () => {
        marks.unhide(botId, ids)
        if (wereKept.length > 0) {
          marks.keep(botId, wereKept)
        }
      }
    })
  }

  return {
    hide: (botId: string, thread: PodThread) => {
      hideMany(botId, [thread])
      onDone()
    },
    hideMany,
    unhide: (botId: string, thread: PodThread) => {
      marks.unhide(botId, [thread.itemsChatId])
      onDone()
      showToast('一覧に戻しました')
    },
    /** Off the tab bar: a desktop tab is closed on the host, the conversation stays in the history. */
    closeTab: async (botId: string, thread: PodThread) => {
      if (closing.current) {
        return
      }
      if (thread.tab === true) {
        closing.current = true
        try {
          if (!facade.closeThreadTab) {
            throw new Error('Desktop tab close unavailable')
          }
          await facade.closeThreadTab(thread.chatId)
        } catch {
          showToast('デスクトップのタブを閉じられませんでした')
          return
        } finally {
          closing.current = false
        }
        input.reloadBots()
      }
      marks.release(botId, [thread.itemsChatId, thread.chatId])
      removeThread(botId, thread, 'closed')
      onDone()
      showToast('タブを閉じました')
    },
    /** Resolves to what to say when the chat is still there, null once it is gone. */
    remove: async (botId: string, thread: PodThread): Promise<string | null> => {
      if (
        !facade.deleteThread ||
        input.deleteAvailability !== 'available' ||
        (facade.threadDeletion && facade.threadDeletion() !== 'available')
      ) {
        return REFUSAL_TEXT.unavailable
      }
      try {
        const result = await facade.deleteThread(thread.itemsChatId)
        // Not found: another delete got there first, so the chat is gone all the same.
        if (result.outcome === 'refused' && result.reason !== 'not-found') {
          return podThreadDeleteRefusalText(result.reason)
        }
      } catch {
        return DELETE_FAILED
      }
      removeThread(botId, thread, 'deleted')
      marks.forget(botId, [thread.itemsChatId, thread.chatId])
      onDone()
      showToast('チャットを削除しました')
      input.forgetThread(botId, thread.itemsChatId)
      return null
    }
  }
}
