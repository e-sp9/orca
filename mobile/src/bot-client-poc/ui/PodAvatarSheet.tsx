// Dressing a bot: its avatar large at the top, the twelve Pod Pals and the twelve colours under
// it. A tap dresses the bot at once (the list, the chat and its theme colour follow), and "初期値
// に戻す" puts it back in the avatar PodChat gave it.
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import {
  POD_PAL_COLORS,
  POD_PAL_LABELS,
  POD_PAL_MOTIFS,
  podPalColorLabel,
  type PodAvatarChoice
} from '../core/pod-pals'
import { PodBotGlyph } from './PodBotGlyph'
import { CheckIcon } from './PodIcons'
import { RefreshIcon } from './PodMenuIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow, podSheetBodyWidth } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

export function PodAvatarSheet(props: {
  bot: PodBot
  glyph: PodGlyph
  /** The person picked something for this bot (so there is a default to go back to). */
  customized: boolean
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onChoose: (choice: PodAvatarChoice) => void
  onReset: () => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  // Until the grid is measured, its width is worked out from the window: a wide sheet opens on
  // six columns at once instead of jumping there from four.
  const { width: windowWidth } = useWindowDimensions()
  const [measuredWidth, setGridWidth] = useState<number | null>(null)
  const gridWidth = measuredWidth ?? podSheetBodyWidth(windowWidth)
  const cell = gridWidth >= 6 * (POD_MIN_TAP_TARGET + 4) ? styles.sixColumns : styles.fourColumns
  const { glyph } = props
  const colorLabel = podPalColorLabel(glyph.color)
  return (
    <PodSheet
      title="アバターとカラー"
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-avatar"
      footer={
        <PodSheetRow
          testID="pod-avatar-reset"
          icon={(color) => <RefreshIcon color={color} size={18} />}
          label="初期値に戻す"
          disabled={!props.customized}
          onPress={props.onReset}
        />
      }
    >
      <View style={styles.hero}>
        <PodBotGlyph glyph={glyph} size={88} ringColor={theme.surface} />
        <Text style={styles.botName}>{props.bot.name}</Text>
        <Text testID="pod-avatar-caption" style={styles.caption}>
          {colorLabel
            ? `${POD_PAL_LABELS[glyph.motif]} · ${colorLabel}`
            : POD_PAL_LABELS[glyph.motif]}
        </Text>
      </View>

      <Text accessibilityRole="header" style={styles.heading}>
        モチーフ
      </Text>
      <View
        accessibilityRole="radiogroup"
        style={styles.grid}
        onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
      >
        {POD_PAL_MOTIFS.map((motif) => {
          const selected = motif === glyph.motif
          return (
            <View key={motif} style={[styles.cell, cell]}>
              <Pressable
                testID={`pod-avatar-motif-${motif}`}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`モチーフ: ${POD_PAL_LABELS[motif]}`}
                onPress={() => props.onChoose({ motif })}
                style={[styles.tile, selected && styles.tileSelected]}
              >
                <PodBotGlyph
                  glyph={{ motif, color: glyph.color }}
                  size={36}
                  ringColor={selected ? theme.surfaceHover : theme.surface}
                />
              </Pressable>
            </View>
          )
        })}
      </View>

      <Text accessibilityRole="header" style={styles.heading}>
        カラー
      </Text>
      <View accessibilityRole="radiogroup" style={styles.grid}>
        {POD_PAL_COLORS.map(({ color, label }) => {
          const selected = color === glyph.color.toUpperCase()
          return (
            <View key={color} style={[styles.cell, cell]}>
              <Pressable
                testID={`pod-avatar-color-${color.slice(1)}`}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`カラー: ${label}`}
                onPress={() => props.onChoose({ color })}
                style={[styles.tile, selected && styles.tileSelected]}
              >
                <View style={[styles.swatch, { backgroundColor: color }]}>
                  {selected ? <CheckIcon color="#FFFFFF" size={15} width={3} /> : null}
                </View>
              </Pressable>
            </View>
          )
        })}
      </View>
    </PodSheet>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    hero: { alignItems: 'center', gap: 10, paddingTop: 4, paddingBottom: 6 },
    botName: { fontSize: 14.5, color: theme.ink, textAlign: 'center' },
    caption: { fontSize: 13.5, color: theme.ink2 },
    heading: {
      fontSize: 13,
      color: theme.ink3,
      paddingHorizontal: 10,
      paddingTop: 12,
      paddingBottom: 4
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: { alignItems: 'center', paddingVertical: 3 },
    fourColumns: { width: '25%' },
    sixColumns: { width: '16.666%' },
    tile: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      borderRadius: 15,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center'
    },
    tileSelected: { backgroundColor: theme.surfaceHover, borderColor: theme.ink },
    swatch: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center'
    }
  })
}
