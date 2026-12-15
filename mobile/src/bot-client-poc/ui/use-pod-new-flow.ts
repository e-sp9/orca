// What the talk list's ＋ leads to, for the shell: starting a new chat with a bot named outright
// (from the 新規作成 sheet or any screen that shows the bot), the bots that sheet offers, and how
// the list shows a section just made there.
import { listJa } from '../locales/pod-list-ja'
import type { PodListFilter } from '../core/pod-bot-list'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodHostLink } from '../core/pod-chat-model'
import type { PodNewBots } from './PodNewSheet'
import type { PodBotsRead } from './use-pod-bots'
import type { PodOrganize } from './use-pod-organize'
import { usePodThreadCreation } from './use-pod-thread-creation'

export function usePodNewFlow(
  state: {
    facade: PodChatFacade
    host: PodHostLink
    botList: PodBotsRead
    /** The bots as the list shows them (with this phone's chat counts). */
    countedBots: readonly PodBot[]
    organize: PodOrganize
    selectedBotId: string | null
    screen: string
  },
  actions: {
    filter: PodListFilter
    setFilter: (filter: PodListFilter) => void
    reloadThreads: () => void
    showToast: (message: string) => void
    onCreated: (botId: string, chatId: string) => void
  }
) {
  const input = { ...state, ...actions }
  const { host, botList, countedBots, organize, showToast } = input
  const connected = host.state === 'connected'
  const creation = usePodThreadCreation({
    facade: input.facade,
    selectedBotId: input.selectedBotId,
    screen: input.screen,
    hasBot: (botId) => botList.bots.some((each) => each.id === botId),
    reloadThreads: input.reloadThreads,
    showToast,
    onCreated: input.onCreated
  })
  const newBots: PodNewBots = {
    bots: countedBots,
    pinnedIds: organize.pinnedIds,
    pinsReady: organize.pinsReady,
    glyphOf: organize.glyphOf,
    loading: botList.loading,
    loaded: botList.loaded,
    error: botList.error,
    onRetry: botList.retry,
    connected,
    creatingBotId: creation.creatingBotId,
    onStart: (botId) => void creation.newThread(botId)
  }
  /** A section made from ＋ is done with: the list shows it, past a Needs you filter that hid it. */
  const showMadeSection = (groupId: string) => {
    const made = organize.groups.groups.find((group) => group.id === groupId)
    if (!made) {
      return
    }
    const members = countedBots.filter((each) => organize.groups.memberOf.get(each.id) === groupId)
    if (input.filter === 'needs-you') {
      input.setFilter('all')
    }
    const showsHeading = members.some((bot) => !organize.pinnedIds.includes(bot.id))
    if (!showsHeading || (organize.groupId !== null && organize.groupId !== groupId)) {
      organize.setGroupId(groupId)
    }
    showToast(
      members.length === 0
        ? listJa.createdSection(made.name)
        : listJa.addedBots(made.name, members.length)
    )
  }
  return { ...creation, newBots, showMadeSection }
}
