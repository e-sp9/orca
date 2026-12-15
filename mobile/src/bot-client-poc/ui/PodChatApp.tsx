// PodChat's root. It knows only the facade, so the same screens run against a paired desktop
// (rpc-pod-chat) or the in-memory demo (mock-pod-chat): the welcome screen until a desktop is
// paired, then PodChatShell. The theme is the system's Light / Dark until one is picked for PodChat.
import type { PodAlertPresenter, PodAlertTarget } from '../core/pod-notify-model'
import { useState } from 'react'
import { StyleSheet, useColorScheme, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodPickedImages, PodThreadDeletion } from '../core/pod-chat-model'
import { PodChatShell } from './PodChatShell'
import { PodPairingWelcome } from './PodPairingWelcome'
import { usePodSafeArea } from './use-pod-safe-area'
import { PodStatusBar } from './PodStatusBar'
import { PodThemeContext, podTheme, type PodThemeMode } from './pod-theme'
import type { PodOrganizeOptions } from './use-pod-organize'

export type PodChatAppProps = {
  /** Null until a desktop is paired: the welcome screen shows instead. */
  facade: PodChatFacade | null
  presenter?: PodAlertPresenter
  alertTarget?: PodAlertTarget | null
  onAlertHandled?: () => void
  deleteAvailability?: PodThreadDeletion
  onPairScan: () => void
  onPairPaste: () => void
  /** Picks screenshots or photos, at most `room` of them; absent where the platform has no
   *  picker wired. */
  pickImages?: (room: number) => Promise<PodPickedImages>
  /** A fixed starting theme (previews); without it PodChat follows the system's Light / Dark. */
  initialThemeMode?: PodThemeMode
  initialBotId?: string
  initialView?: 'list' | 'chat'
  insets?: { top: number; bottom: number; left?: number; right?: number }
} & PodOrganizeOptions

export function PodChatApp(props: PodChatAppProps) {
  const system = useColorScheme()
  // The system's appearance until the menu picks one for PodChat (and again once it says so).
  const [picked, setMode] = useState<PodThemeMode | null>(props.initialThemeMode ?? null)
  const mode: PodThemeMode = picked ?? (system === 'dark' ? 'dark' : 'light')
  const theme = podTheme(mode)
  const safeArea = usePodSafeArea()
  const insets = {
    top: props.insets?.top ?? 0,
    bottom: props.insets?.bottom ?? 0,
    left: props.insets?.left ?? safeArea?.left ?? 0,
    right: props.insets?.right ?? safeArea?.right ?? 0
  }
  return (
    <PodThemeContext.Provider value={theme}>
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <PodStatusBar mode={mode} />
        {props.facade ? (
          <PodChatShell
            key={JSON.stringify([props.facade.source, props.facade.getHost().hostId])}
            {...props}
            facade={props.facade}
            insets={insets}
            mode={mode}
            followingSystem={picked === null}
            onMode={setMode}
          />
        ) : (
          <PodPairingWelcome
            onScan={props.onPairScan}
            onPaste={props.onPairPaste}
            topInset={insets.top}
            bottomInset={insets.bottom}
          />
        )}
      </View>
    </PodThemeContext.Provider>
  )
}

const styles = StyleSheet.create({ root: { flex: 1 } })
