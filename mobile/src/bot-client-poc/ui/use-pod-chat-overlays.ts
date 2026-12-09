import { useRef, useState } from 'react'
import { Keyboard, type GestureResponderEvent } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodVisualMessage } from '../core/pod-chat-model'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { usePodChatSheet } from './use-pod-chat-sheet'

export function usePodChatOverlays(
  facade: PodChatFacade,
  setProfileBotId: (id: string | null) => void
) {
  const [menu, setMenu] = useState<{ kind: 'chat' | 'profile'; origin: PodFocusTarget } | null>(
    null
  )
  const closeMenu = () => setMenu(null)
  const sheetOrigin = useRef<PodFocusTarget>(null)
  const profileOrigin = useRef<PodFocusTarget>(null)
  const { sheet, setSheet, openVisual: readVisual } = usePodChatSheet(facade)

  const prepareSheet = (origin: PodFocusTarget) => {
    closeMenu()
    Keyboard.dismiss()
    sheetOrigin.current = origin
  }
  const openHost = (origin: PodFocusTarget) => {
    prepareSheet(origin)
    setSheet({ kind: 'host' })
  }
  const openProfile = (botId: string | null, origin: PodFocusTarget) => {
    closeMenu()
    Keyboard.dismiss()
    profileOrigin.current = origin
    setProfileBotId(botId)
  }
  const openVisual = (
    chatId: string | null,
    visual: PodVisualMessage,
    event: GestureResponderEvent
  ) => {
    if (chatId) {
      prepareSheet(podPressOrigin(event))
      readVisual(chatId, visual)
    }
  }
  const openImage = (uri: string, name: string, event: GestureResponderEvent) => {
    prepareSheet(podPressOrigin(event))
    setSheet({ kind: 'image', uri, name })
  }
  return {
    menu,
    setMenu,
    closeMenu,
    sheet,
    setSheet,
    openVisual,
    openImage,
    prepareSheet,
    openHost,
    openProfile,
    sheetOrigin,
    profileOrigin
  }
}
