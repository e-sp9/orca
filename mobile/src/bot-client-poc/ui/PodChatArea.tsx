// The chat's pane: the open chat, and the bot's profile over it when that is open. The chat under
// a profile keeps its place (its scroll, its draft, its search) and is hidden from touch and from
// screen readers until the profile closes.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { PodOverlayBackground } from './PodOverlay'
import { PodBotProfile, type PodBotProfileProps } from './PodBotProfile'

export function PodChatArea({
  profile,
  children
}: {
  /** The open bot's profile, or null while its chat is what shows. */
  profile: PodBotProfileProps | null
  children: ReactNode
}) {
  const covered = profile !== null
  return (
    <View style={styles.area}>
      <PodOverlayBackground covered={covered} style={styles.area}>
        {children}
      </PodOverlayBackground>
      {profile ? <PodBotProfile {...profile} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({ area: { flex: 1 } })
