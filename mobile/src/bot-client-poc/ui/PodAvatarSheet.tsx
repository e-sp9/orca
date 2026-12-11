// A bot's look, large at the top with what can be picked under it. A bot whose desktop set a
// picture (or an emoji) keeps it: only its theme colour is picked here, "自動" taking the
// picture's own colour. Any other bot picks one of the twelve shapes and one of twelve colours. A
// tap applies at once (the list, the chat and its theme colour follow), and "初期値に戻す" puts the
// bot back in the look PodChat gave it.
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { podBotThemeColor } from '../core/pod-bot-theme'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import {
  POD_GLYPH_COLORS,
  POD_SHAPE_LABELS,
  POD_SHAPES,
  podLookCaption,
  type PodAvatarChoice,
  type PodAvatarPatch,
  type PodHostLook
} from '../core/pod-shapes'
import { PodBotGlyph } from './PodBotGlyph'
import { CheckIcon } from './PodIcons'
import { RefreshIcon } from './PodMenuIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow, podSheetBodyWidth } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

function Swatch(props: {
  testID: string
  label: string
  selected: boolean
  color: string
  cell: object
  styles: ReturnType<typeof createStyles>
  onPress: () => void
}) {
  const { styles } = props
  return (
    <View style={[styles.cell, props.cell]}>
      <Pressable
        testID={props.testID}
        accessibilityRole="radio"
        aria-checked={props.selected}
        accessibilityState={{ checked: props.selected }}
        accessibilityLabel={props.label}
        onPress={props.onPress}
        style={[styles.tile, props.selected && styles.tileSelected]}
      >
        <View style={[styles.swatch, { backgroundColor: props.color }]}>
          {props.selected ? <CheckIcon color="#FFFFFF" size={15} width={3} /> : null}
        </View>
      </Pressable>
    </View>
  )
}

export function PodAvatarSheet(props: {
  bot: PodBot
  glyph: PodGlyph
  hostLook: PodHostLook
  /** What the person picked for this bot, if anything (so there is a default to go back to). */
  avatarChoice: PodAvatarChoice | undefined
  /** The bot's colour with nothing picked: its picture's, its host's or its own default. */
  autoColor: string
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onChoose: (choice: PodAvatarPatch) => void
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
  const { glyph, hostLook, avatarChoice: choice } = props
  const picked = choice?.color?.toUpperCase() ?? null
  const waiting = hostLook === 'picture' && !glyph.picture
  const sourceNote = waiting
    ? 'PC の画像を表示できないため、シェイプを表示しています。'
    : hostLook === 'picture'
      ? 'アバターは PC で設定した画像です。'
      : 'アバターは PC で設定した絵文字です。'
  const autoLabel = waiting ? '自動（シェイプの色）' : '自動（アバターの色）'
  const autoSelected = picked === null
  // A desktop picture's own colour, on a row of its own above the twelve.
  const autoRow = (
    <Pressable
      testID="pod-avatar-color-auto"
      accessibilityRole="radio"
      aria-checked={autoSelected}
      accessibilityState={{ checked: autoSelected }}
      accessibilityLabel={`テーマカラー: ${autoLabel}`}
      onPress={() => props.onChoose({ color: null })}
      style={[styles.autoRow, autoSelected && styles.tileSelected]}
    >
      <View style={[styles.swatch, { backgroundColor: podBotThemeColor(props.autoColor) }]}>
        {autoSelected ? <CheckIcon color="#FFFFFF" size={15} width={3} /> : null}
      </View>
      <Text style={styles.autoLabel}>{autoLabel}</Text>
    </Pressable>
  )
  const colorGrid = (
    <View
      accessibilityRole="radiogroup"
      style={styles.grid}
      onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
    >
      {hostLook ? autoRow : null}
      {POD_GLYPH_COLORS.map(({ color, label }) => (
        <Swatch
          key={color}
          testID={`pod-avatar-color-${color.slice(1)}`}
          label={`カラー: ${label}`}
          selected={hostLook ? picked === color : color === glyph.color.toUpperCase()}
          color={color}
          cell={cell}
          styles={styles}
          onPress={() => props.onChoose({ color })}
        />
      ))}
    </View>
  )
  return (
    <PodSheet
      title={hostLook ? 'テーマカラー' : 'アバターとカラー'}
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
          disabled={choice === undefined}
          onPress={props.onReset}
        />
      }
    >
      <View style={styles.hero}>
        <PodBotGlyph glyph={glyph} size={88} ringColor={theme.surface} />
        <Text style={styles.botName}>{props.bot.name}</Text>
        <Text testID="pod-avatar-caption" style={styles.caption}>
          {podLookCaption(glyph, hostLook, choice)}
        </Text>
      </View>

      {hostLook ? (
        <>
          <Text accessibilityRole="header" style={styles.heading}>
            テーマカラー
          </Text>
          <Text style={styles.note}>{sourceNote}送信ボタンと Dark の吹き出しの色を選べます。</Text>
          {colorGrid}
        </>
      ) : (
        <>
          <Text accessibilityRole="header" style={styles.heading}>
            シェイプ
          </Text>
          <View accessibilityRole="radiogroup" style={styles.grid}>
            {POD_SHAPES.map((shape) => {
              const selected = shape === glyph.shape
              return (
                <View key={shape} style={[styles.cell, cell]}>
                  <Pressable
                    testID={`pod-avatar-shape-${shape}`}
                    accessibilityRole="radio"
                    aria-checked={selected}
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`シェイプ: ${POD_SHAPE_LABELS[shape]}`}
                    onPress={() => props.onChoose({ shape })}
                    style={[styles.tile, selected && styles.tileSelected]}
                  >
                    <PodBotGlyph
                      glyph={{ shape, color: glyph.color }}
                      size={34}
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
          {colorGrid}
        </>
      )}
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
    note: {
      fontSize: 12.5,
      lineHeight: 18,
      color: theme.ink3,
      paddingHorizontal: 10,
      paddingBottom: 6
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
    },
    autoRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: POD_MIN_TAP_TARGET,
      marginBottom: 4,
      paddingHorizontal: 13,
      borderRadius: 15,
      borderWidth: 2,
      borderColor: 'transparent'
    },
    autoLabel: { fontSize: 14.5, color: theme.ink }
  })
}
