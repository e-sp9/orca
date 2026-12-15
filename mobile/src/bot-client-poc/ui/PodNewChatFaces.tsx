// The ＋ sheet's row of faces: whom a new chat starts with. Pins come first wearing the stage's
// star, then the most recent others; a row too long for the sheet scrolls sideways with a half
// tile showing at the edge and ends on すべての Bot. A tap starts the chat at once: the tapped
// face spins until the host answers and the others wait, dimmed, so one tap makes one chat.
import { listJa } from '../locales/pod-list-ja'
import { useMemo } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { podNewFaceLayout, type PodNewFace } from '../core/pod-new-menu'
import { PodBotGlyph } from './PodBotGlyph'
import { AllBotsIcon } from './PodOrganizeIcons'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

const FACE = 52

export function podNewFaceLabel(bot: Pick<PodBot, 'name'>, pinned: boolean): string {
  return `${bot.name}と新しいチャットを始める${pinned ? '（ピン留め済み）' : ''}`
}

export function PodNewChatFaces(props: {
  faces: readonly PodNewFace[]
  /** Bots left out of the row: it ends on すべての Bot. */
  more: boolean
  /** The sheet body's width (podSheetBodyWidth). */
  bodyWidth: number
  glyphOf: (bot: PodBot) => PodGlyph
  /** The bot whose chat is being made now. */
  creatingBotId: string | null
  /** Offline: the faces show who is there, and wait. */
  disabled: boolean
  onStart: (botId: string) => void
  onAll: () => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { width, scrolls, showAll } = podNewFaceLayout(
    props.bodyWidth,
    props.faces.length,
    props.more
  )
  const busy = props.creatingBotId !== null
  return (
    <ScrollView
      horizontal
      testID="pod-new-faces"
      scrollEnabled={scrolls}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.row}
    >
      {props.faces.map(({ bot, pinned }) => {
        const creating = props.creatingBotId === bot.id
        const waiting = props.disabled || (busy && !creating)
        return (
          <Pressable
            key={bot.id}
            testID={`pod-new-face-${bot.id}`}
            accessibilityRole="button"
            accessibilityLabel={podNewFaceLabel(bot, pinned)}
            accessibilityState={{ busy: creating, disabled: waiting || creating }}
            disabled={waiting || creating}
            onPress={() => props.onStart(bot.id)}
            style={({ pressed }) => [
              styles.tile,
              { width },
              pressed && styles.tilePressed,
              waiting && styles.tileWaiting
            ]}
          >
            <View style={styles.glyph}>
              <PodBotGlyph
                glyph={props.glyphOf(bot)}
                size={FACE}
                starred={pinned}
                ringColor={theme.surface}
              />
              {creating ? (
                <View style={styles.spinner} testID="pod-new-face-busy">
                  <View style={styles.veil} />
                  <ActivityIndicator color={theme.ink} />
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.name}>
              {bot.name}
            </Text>
          </Pressable>
        )
      })}
      {showAll ? (
        <Pressable
          testID="pod-new-face-all"
          accessibilityRole="button"
          accessibilityLabel={listJa.chooseBot}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={props.onAll}
          style={({ pressed }) => [
            styles.tile,
            { width },
            pressed && styles.tilePressed,
            busy && styles.tileWaiting
          ]}
        >
          <View style={[styles.allCircle, { backgroundColor: theme.surfaceSoft }]}>
            <AllBotsIcon color={theme.ink2} size={22} />
          </View>
          <Text numberOfLines={2} style={[styles.name, { color: theme.ink2 }]}>
            {listJa.allBots}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 4 },
    tile: {
      alignItems: 'center',
      gap: 7,
      minHeight: POD_MIN_TAP_TARGET,
      paddingTop: 6,
      paddingBottom: 8,
      paddingHorizontal: 4,
      borderRadius: 18
    },
    tilePressed: { backgroundColor: theme.surfaceSoft },
    tileWaiting: { opacity: 0.4 },
    glyph: { width: FACE, height: FACE },
    spinner: {
      position: 'absolute',
      left: -3,
      top: -3,
      width: FACE + 6,
      height: FACE + 6,
      borderRadius: (FACE + 6) / 2,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden'
    },
    veil: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: theme.surface,
      opacity: 0.72
    },
    allCircle: {
      width: FACE,
      height: FACE,
      borderRadius: FACE / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    name: {
      alignSelf: 'stretch',
      textAlign: 'center',
      fontSize: 12.5,
      color: theme.ink
    }
  })
}
