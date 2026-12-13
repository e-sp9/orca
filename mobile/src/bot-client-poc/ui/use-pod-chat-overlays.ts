import { useRef, useState } from 'react'
import { Keyboard, type GestureResponderEvent } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodHostLink, PodVisualMessage } from '../core/pod-chat-model'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import type { PodOpenImage } from './PodHostImage'
import { usePodChatSheet } from './use-pod-chat-sheet'
import { usePodUsageEntries } from './use-pod-usage'

export function usePodChatOverlays(
  facade: PodChatFacade,
  setProfileBotId: (id: string | null) => void,
  context: { host: PodHostLink; now: number; showToast: (message: string) => void }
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
    event: GestureResponderEvent,
    workspaceId: string | null
  ) => {
    if (chatId) {
      prepareSheet(podPressOrigin(event))
      readVisual(chatId, visual, workspaceId)
    }
  }
  const openImage: PodOpenImage = (image, event) => {
    prepareSheet(podPressOrigin(event))
    setSheet({ kind: 'image', ...image })
  }
  // The host's AI usage: the list's button, the chat menu's row and the 使用量とリミット sheet.
  const usage = usePodUsageEntries({
    facade,
    ...context,
    open: sheet?.kind === 'usage',
    openSheet: (origin) => {
      prepareSheet(origin)
      setSheet({ kind: 'usage' })
    },
    closeSheet: () => setSheet(null)
  })
  return {
    usage,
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
