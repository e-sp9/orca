// The pinned stage at the top of the talk list: the bots the person pinned, large, and no others.
// One stands alone in the middle, two share a row, three fill it, and from four on they wrap three
// to a row. Each wears its star; a green dot says it is working and a small orange one that it
// waits on the person.
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { usePodTheme, type PodTheme } from './pod-theme'

/** One bot stands large; more share the width. */
export function podStageGlyphSize(count: number, wide: boolean): number {
  if (count <= 1) {
    return wide ? 84 : 92
  }
  if (count === 2) {
    return wide ? 74 : 80
  }
  if (count === 3) {
    return wide ? 68 : 72
  }
  return wide ? 60 : 66
}

export function PodTalkListStage(props: {
  bots: readonly PodBot[]
  wide: boolean
  canvas: string
  selectedBotId: string | null
  glyphOf: (bot: PodBot) => PodGlyph
  onSelectBot: (botId: string) => void
  /** Long press, right click and the screen reader's actions (podBotPress). */
  pressOf: (bot: PodBot) => object
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const count = props.bots.length
  const size = podStageGlyphSize(count, props.wide)
  const column = count === 1 ? styles.one : count === 2 ? styles.two : styles.three
  return (
    <View style={styles.stage} testID="pod-pinned-stage">
      {props.bots.map((bot) => {
        const selected = bot.id === props.selectedBotId
        return (
          <View key={bot.id} style={column}>
            <Pressable
              testID={`pod-pinned-${bot.id}`}
              accessibilityRole="button"
              {...props.pressOf(bot)}
              onPress={() => props.onSelectBot(bot.id)}
              style={({ pressed }) => [styles.item, (selected || pressed) && styles.selected]}
            >
              <PodBotGlyph
                glyph={props.glyphOf(bot)}
                size={size}
                starred
                working={bot.working === true}
                ringColor={selected ? theme.surfaceHover : props.canvas}
              />
              <View style={styles.label}>
                <Text numberOfLines={2} style={[styles.name, selected && styles.nameSelected]}>
                  {bot.name}
                </Text>
                {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
              </View>
              {bot.chatCount && bot.chatCount > 1 ? (
                <Text style={{ color: theme.ink3, fontSize: 12 }}>{bot.chatCount} チャット</Text>
              ) : null}
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    stage: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      rowGap: 2,
      paddingHorizontal: 10,
      paddingTop: 10,
      paddingBottom: 12
    },
    one: { width: '62%', maxWidth: 240 },
    two: { width: '44%', maxWidth: 200 },
    three: { width: '33.333%', maxWidth: 190 },
    item: {
      alignItems: 'center',
      gap: 10,
      marginHorizontal: 2,
      paddingTop: 12,
      paddingBottom: 10,
      paddingHorizontal: 4,
      borderRadius: 22
    },
    selected: { backgroundColor: theme.surfaceHover },
    label: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      maxWidth: '100%'
    },
    name: {
      flexShrink: 1,
      textAlign: 'center',
      fontSize: 13,
      fontWeight: '400',
      color: theme.ink2
    },
    nameSelected: { color: theme.ink, fontWeight: '500' },
    // What waits on you: one small quiet dot, never a number.
    needsDot: {
      flexShrink: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.accent
    }
  })
}
