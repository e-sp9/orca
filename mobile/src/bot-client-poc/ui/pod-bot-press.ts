// What a bot on the talk list answers to besides a tap, the same on a pinned tile and on a row: a
// long press (a right click in the web preview) opens its quick menu, and a screen reader gets the
// menu and the pin as actions of their own, with the bot's state read out in its label.
import { listJa } from '../locales/pod-list-ja'
import type { PodBot } from '../core/pod-chat-model'
import { podBotWorkerSpoken } from '../core/pod-workers'
import type { PodFocusTarget } from './PodOverlay'
import { podContextMenu } from './pod-context-menu'

export type PodBotPress = {
  onMenu: (botId: string, origin: PodFocusTarget) => void
  onTogglePin: (botId: string) => void
}

export function podBotPress(
  bot: PodBot,
  pinned: boolean,
  groupName: string | null,
  press: PodBotPress,
  origin: PodFocusTarget,
  unread = false
) {
  const workers = podBotWorkerSpoken(bot)
  const state = [pinned ? 'ピン留め済み' : 'ピン留めなし']
  if (unread) {
    state.push('新着あり')
  }
  if (bot.working === null) {
    state.push('実行状況を取得できません')
  } else if (bot.working) {
    state.push('実行中')
  } else if (!workers) {
    state.push('実行していません')
  }
  if (workers) {
    state.push(workers)
  }
  if (bot.needsYou > 0) {
    state.push(`Needs you ${bot.needsYou} 件`)
  }
  if (bot.chatCount && bot.chatCount > 1) {
    state.push(`${bot.chatCount} チャット`)
  }
  if (groupName !== null) {
    state.push(`セクション ${groupName}`)
  }
  const openMenu = () => press.onMenu(bot.id, origin)
  return {
    accessibilityLabel: `${bot.name}（${state.join('、')}）`,
    accessibilityHint: listJa.holdMenu,
    accessibilityActions: [
      { name: 'openMenu', label: listJa.openMenu },
      { name: 'togglePin', label: pinned ? 'ピン留めを外す' : 'ピン留めする' }
    ],
    onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'openMenu') {
        openMenu()
      } else if (event.nativeEvent.actionName === 'togglePin') {
        press.onTogglePin(bot.id)
      }
    },
    delayLongPress: 380,
    onLongPress: openMenu,
    ...podContextMenu(openMenu)
  }
}
