// What a bot on the talk list answers to besides a tap, the same on a pinned tile and on a row: a
// long press (a right click in the web preview) opens its quick menu, and a screen reader gets the
// menu and the pin as actions of their own, with the bot's state read out in its label.
import type { GestureResponderEvent } from 'react-native'
import type { PodBot } from '../core/pod-chat-model'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { podContextMenu } from './pod-context-menu'

export type PodBotPress = {
  onMenu: (botId: string, origin: PodFocusTarget) => void
  onTogglePin: (botId: string) => void
}

export function podBotPress(
  bot: PodBot,
  pinned: boolean,
  groupName: string | null,
  press: PodBotPress
) {
  const state = [
    pinned ? 'ピン留め済み' : 'ピン留めなし',
    bot.working === null ? '実行状況を取得できません' : bot.working ? '実行中' : '実行していません'
  ]
  if (bot.needsYou > 0) {
    state.push(`要確認 ${bot.needsYou} 件`)
  }
  if (groupName !== null) {
    state.push(`グループ ${groupName}`)
  }
  const openMenu = (origin: PodFocusTarget) => press.onMenu(bot.id, origin)
  return {
    accessibilityLabel: `${bot.name}（${state.join('、')}）`,
    accessibilityHint: '長押しでメニューを開きます',
    accessibilityActions: [
      { name: 'openMenu', label: 'メニューを開く' },
      { name: 'togglePin', label: pinned ? 'ピン留めを外す' : 'ピン留めする' }
    ],
    onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'openMenu') {
        openMenu(null)
      } else if (event.nativeEvent.actionName === 'togglePin') {
        press.onTogglePin(bot.id)
      }
    },
    delayLongPress: 380,
    onLongPress: (event: GestureResponderEvent) => openMenu(podPressOrigin(event)),
    ...podContextMenu(openMenu)
  }
}
