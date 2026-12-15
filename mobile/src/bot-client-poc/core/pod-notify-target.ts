import { notifyJa } from '../locales/pod-notify-ja'
import { chatPaneKeySessionId } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { botItemUidOfPaneKey } from '../../../../src/shared/bots/bot-notification-pane-keys'
import type { PodBot, PodThread } from './pod-chat-model'
import type { PodChatFacade } from './pod-chat-facade'
import type { PodAlertEvent, PodAlertTarget, PodAlertView } from './pod-notify-model'

export type PodNotifyBot = Pick<PodBot, 'id' | 'workspaceId' | 'homeChatId'>

export function podAlertTarget(
  hostId: string,
  bots: readonly PodNotifyBot[],
  event: Extract<PodAlertEvent, { type: 'notification' }>
): PodAlertTarget | null {
  const bot = bots.find((each) => each.workspaceId && each.workspaceId === event.worktreeId)
  const chatId = chatPaneKeySessionId(event.paneKey ?? '')
  const base = { v: 1, hostId, botId: bot?.id ?? null, itemUid: null } as const
  if (event.source === 'agent-task-complete') {
    if (event.agentState === 'blocked' && (!bot || !chatId)) {
      return { ...base, kind: 'blocked', chatId: null }
    }
    if (bot && chatId && (event.agentState === 'done' || event.agentState === 'blocked')) {
      return { ...base, kind: event.agentState, chatId }
    }
  }
  if (bot && event.source === 'plugin') {
    if (event.notificationId?.startsWith('bot-item-ask:')) {
      const itemUid = botItemUidOfPaneKey(event.paneKey)
      return itemUid ? { ...base, kind: 'item', chatId: null, itemUid } : null
    }
    if (event.notificationId?.startsWith('bot-could-not-finish:')) {
      return { ...base, kind: 'failed', chatId: chatId ?? bot.homeChatId }
    }
  }
  return null
}

export function podAlreadyViewing(target: PodAlertTarget, view: PodAlertView | null): boolean {
  return (
    view !== null &&
    target.hostId === view.hostId &&
    target.botId === view.botId &&
    (target.kind === 'item' ||
      (target.chatId !== null &&
        (target.chatId === view.chatId || target.chatId === view.itemsChatId)))
  )
}

export type PodAlertDestination =
  | { kind: 'list'; notice?: string }
  | { kind: 'bot'; botId: string; thread: PodThread | null; itemUid?: string; notice?: string }

export async function podAlertDestination(
  facade: PodChatFacade,
  bots: readonly PodNotifyBot[],
  target: PodAlertTarget,
  signal: AbortSignal
): Promise<PodAlertDestination> {
  const bot = bots.find((each) => each.id === target.botId)
  if (facade.getHost().hostId !== target.hostId) {
    return { kind: 'list', notice: notifyJa.missingHost }
  }
  if (!bot) {
    return target.botId ? { kind: 'list', notice: notifyJa.missingBot } : { kind: 'list' }
  }
  const home = { kind: 'bot', botId: bot.id, thread: null } as const
  try {
    const item = target.kind === 'item'
    const chatId = item
      ? (await facade.listItemAsks(bot.id, null, signal)).find(
          (ask) => ask.itemUid === target.itemUid
        )?.chatId
      : target.chatId
    if (!chatId || (!item && chatId === bot.homeChatId)) {
      return home
    }
    const threads = await facade.listThreads(bot.id, signal)
    const thread = threads.find((each) =>
      item ? each.itemsChatId === chatId : each.chatId === chatId || each.itemsChatId === chatId
    )
    return thread
      ? { ...home, thread }
      : item && target.itemUid
        ? { ...home, itemUid: target.itemUid }
        : { ...home, notice: notifyJa.missingChat }
  } catch {
    return { ...home, notice: notifyJa.readFailure }
  }
}
