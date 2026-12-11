// A bot's place on the list as its chat tree tells it: which chats are open, whether one replies,
// its workers, its newest activity and Home's last words. The list's whole read and a later read of
// one bot (a change the host announced) work it out the same way, and a chat deleted here leaves
// every count at once.
import type { PodBot, PodThread } from './pod-chat-model'
import { podBotChatIds } from './pod-thread-shelves'
import { podBotWorkers, podBotWorkersOf } from './pod-workers'

/** The bot with what its chats say; `withPreview` takes Home's last words for the list's line. */
export function podBotWithThreads(
  bot: PodBot,
  threads: readonly PodThread[],
  withPreview: boolean
): PodBot {
  const home = withPreview ? (threads.find((thread) => thread.home) ?? threads[0]) : undefined
  const chatIds = podBotChatIds(threads)
  return {
    ...bot,
    chatIds,
    chatCount: chatIds.open.length,
    working: threads.some((thread) => thread.live === 'replying'),
    ...podBotWorkersOf(threads),
    preview: home?.preview ?? bot.preview,
    lastActiveAt:
      threads.reduce(
        (last, thread) => Math.max(last, thread.lastActiveAt),
        bot.lastActiveAt ?? 0
      ) || null
  }
}

/** The bot without the chats deleted here (by stable chat id): its chats and its workers both. */
export function podBotWithoutChats(bot: PodBot, gone: ReadonlySet<string> | undefined): PodBot {
  if (!gone || gone.size === 0) {
    return bot
  }
  const next: PodBot = bot.workerChats
    ? { ...bot, ...podBotWorkers(bot.workerChats, gone) }
    : { ...bot }
  if (bot.chatIds) {
    const open = bot.chatIds.open.filter((id) => !gone.has(id))
    const past = bot.chatIds.past.filter((id) => !gone.has(id))
    next.chatIds = { open, past }
    next.chatCount = open.length
  }
  return next
}
