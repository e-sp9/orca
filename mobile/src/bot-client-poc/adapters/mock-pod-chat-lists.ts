// The demo host's bot list as the RPC adapter builds it from each bot's chat tree: its open and
// past chats, and the workers its chats have out.
import type { PodBot } from '../core/pod-chat-model'
import { podBotChatIds } from '../core/pod-thread-shelves'
import { podBotWorkersOf } from '../core/pod-workers'
import type { MockBot } from './mock-pod-chat-demo-data'

export function mockListedBots(bots: readonly MockBot[]): PodBot[] {
  return bots.map((each) => {
    const threads = each.chats.map((chat) => chat.thread)
    const chatIds = podBotChatIds(threads)
    return { ...each.bot, chatIds, chatCount: chatIds.open.length, ...podBotWorkersOf(threads) }
  })
}
