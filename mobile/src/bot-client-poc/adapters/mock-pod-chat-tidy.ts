// The demo host's side of tidying chats: a delete takes the chat out of the bot's chats (Home and
// the chats in DEMO_DELETE_REFUSALS are refused, as a desktop refuses them), and a tab close leaves
// the chat in the history with its tab closed.
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { MockBot, MockChat } from './mock-pod-chat-demo-data'
import { DEMO_DELETE_REFUSALS } from './mock-pod-chat-demo-threads'

export function mockPodChatTidy(deps: {
  findChat: (chatId: string) => { bot: MockBot; chat: MockChat } | null
  /** The chat left its bot: its listeners stop and the bot's counts are worked out again. */
  onDeleted: (bot: MockBot, chatId: string) => void
}): Required<Pick<PodChatFacade, 'threadDeletion' | 'deleteThread' | 'closeThreadTab'>> {
  return {
    threadDeletion: () => 'available',
    async deleteThread(itemsChatId) {
      const found = deps.findChat(itemsChatId)
      if (!found) {
        return { outcome: 'refused', reason: 'not-found' }
      }
      const refused = found.chat.thread.home ? 'home' : DEMO_DELETE_REFUSALS[itemsChatId]
      if (refused) {
        return { outcome: 'refused', reason: refused }
      }
      found.bot.chats = found.bot.chats.filter((chat) => chat !== found.chat)
      deps.onDeleted(found.bot, itemsChatId)
      return { outcome: 'deleted' }
    },
    async closeThreadTab(chatId) {
      const found = deps.findChat(chatId)
      if (found) {
        found.chat.thread = { ...found.chat.thread, tab: false }
      }
    }
  }
}
