// How a pinned bot's tile and a listed bot's row look, apart from where they sit: the stage and
// the list draw them inside their Pressables, and a drag's floating copy draws the very same face,
// so what floats under the finger is exactly what was picked up.
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { podBotBusy, podBotWorkerLine } from '../core/pod-workers'
import { PodBotGlyph } from './PodBotGlyph'
import { usePodTheme, type PodTheme } from './pod-theme'

export const POD_TILE_RADIUS = 22
export const POD_ROW_RADIUS = 18

export function usePodTalkFaceStyles() {
  const theme = usePodTheme()
  return useMemo(() => ({ theme, styles: createStyles(theme) }), [theme])
}

export type PodTalkFaceStyles = ReturnType<typeof usePodTalkFaceStyles>

export function PodStageTileFace(props: {
  bot: PodBot
  glyph: PodGlyph
  size: number
  selected: boolean
  /** The fill around the glyph's ring: the tile's own fill. */
  ringColor: string
  look: PodTalkFaceStyles
}) {
  const { bot, look } = props
  const { styles, theme } = look
  return (
    <>
      <PodBotGlyph
        glyph={props.glyph}
        size={props.size}
        starred
        working={podBotBusy(bot)}
        workers={bot.runningWorkerCount ?? 0}
        ringColor={props.ringColor}
      />
      <View style={styles.label}>
        <Text numberOfLines={2} style={[styles.name, props.selected && styles.nameSelected]}>
          {bot.name}
        </Text>
        {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
      </View>
      {bot.chatCount && bot.chatCount > 1 ? (
        <Text style={{ color: theme.ink3, fontSize: 12 }}>{bot.chatCount} チャット</Text>
      ) : null}
    </>
  )
}

export function PodBotRowFace(props: {
  bot: PodBot
  glyph: PodGlyph
  wide: boolean
  ringColor: string
  now: number
  look: PodTalkFaceStyles
}) {
  const { bot, look } = props
  const { styles } = look
  // Workers out say so in the preview's place: what they do matters more than the last words.
  const workerLine = podBotWorkerLine(bot)
  const metadata = (
    <>
      {bot.chatCount && bot.chatCount > 1 ? (
        <Text style={styles.rowTime}>{bot.chatCount} チャット</Text>
      ) : null}
      {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
    </>
  )
  return (
    <>
      <PodBotGlyph
        glyph={props.glyph}
        size={props.wide ? 44 : 48}
        working={podBotBusy(bot)}
        ringColor={props.ringColor}
      />
      <View style={styles.rowBody}>
        <View style={styles.rowLine}>
          <Text numberOfLines={1} style={styles.rowName}>
            {bot.name}
          </Text>
          <Text numberOfLines={1} style={styles.rowTime}>
            {podRelativeTime(bot.lastActiveAt, props.now)}
          </Text>
        </View>
        {workerLine ? (
          <View style={[styles.rowLine, styles.workerLine]}>
            <View style={styles.workerText} testID={`pod-bot-workers-${bot.id}`}>
              <Text style={styles.workerStatus}>{workerLine.status}</Text>
              {workerLine.task ? (
                <Text numberOfLines={1} style={styles.workerTask}>
                  {workerLine.task}
                </Text>
              ) : null}
            </View>
            {(bot.chatCount ?? 0) > 1 || bot.needsYou > 0 ? (
              <View style={styles.rowMetadata}>{metadata}</View>
            ) : null}
          </View>
        ) : (
          <View style={styles.rowLine}>
            <Text numberOfLines={1} style={styles.rowPreview}>
              {bot.preview ?? (bot.paused ? '一時停止中' : ' ')}
            </Text>
            {metadata}
          </View>
        )}
      </View>
    </>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    tile: {
      alignItems: 'center',
      gap: 10,
      marginHorizontal: 2,
      paddingTop: 12,
      paddingBottom: 10,
      paddingHorizontal: 4,
      borderRadius: POD_TILE_RADIUS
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
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 72,
      marginHorizontal: 6,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: POD_ROW_RADIUS
    },
    rowBody: { flex: 1, minWidth: 0, gap: 3 },
    rowLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10
    },
    rowName: { flex: 1, fontSize: 16, fontWeight: '500', color: theme.ink, letterSpacing: -0.1 },
    rowTime: { flexShrink: 0, fontSize: 12, color: theme.ink3, fontVariant: ['tabular-nums'] },
    rowPreview: { flex: 1, fontSize: 14, lineHeight: 20, color: theme.ink3 },
    workerLine: { flexWrap: 'wrap', rowGap: 3 },
    workerText: {
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      maxWidth: '100%'
    },
    workerStatus: {
      flexShrink: 0,
      fontSize: 14,
      lineHeight: 20,
      color: theme.ink2,
      fontWeight: '500'
    },
    workerTask: { flex: 1, width: 0, fontSize: 14, lineHeight: 20, color: theme.ink2 },
    rowMetadata: { flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 'auto' }
  })
}
