import { listJa } from '../locales/pod-list-ja'
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { Diamond, Wave } from './PodVector'
import { usePodTheme, type PodTheme } from './pod-theme'

export const POD_ROW_RADIUS = 10
export function usePodTalkFaceStyles() {
  const theme = usePodTheme()
  return useMemo(() => ({ theme, styles: createStyles(theme) }), [theme])
}
export function PodBotRowFace(props: {
  bot: PodBot
  glyph: PodGlyph
  wide: boolean
  ringColor: string
  now: number
  look: ReturnType<typeof usePodTalkFaceStyles>
  unread?: boolean
}) {
  const {
    bot,
    look: { styles, theme }
  } = props
  const count = bot.runningWorkerCount ?? 0
  return (
    <>
      <PodBotGlyph
        glyph={props.glyph}
        size={props.wide ? 42 : 46}
        working={bot.working === true}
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
        <View style={styles.rowLine}>
          {bot.needsYou > 0 ? (
            <View style={styles.status}>
              <Diamond color={theme.accent} />
              <Text style={styles.needs}>
                {listJa.needsYou} {bot.needsYou}
              </Text>
            </View>
          ) : (
            <Text numberOfLines={1} style={styles.rowPreview}>
              {bot.preview ?? (bot.paused ? listJa.paused : ' ')}
            </Text>
          )}
          {count > 0 ? (
            <View style={styles.status} testID="pod-glyph-workers">
              <Wave color={theme.online} />
              <Text style={styles.active}>{count}</Text>
            </View>
          ) : null}
          {props.unread ? <View style={styles.unread} /> : null}
        </View>
      </View>
    </>
  )
}
function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 72,
      paddingLeft: 13,
      paddingRight: 16,
      borderLeftWidth: 3,
      borderLeftColor: 'transparent'
    },
    selected: { backgroundColor: theme.accentSoft, borderLeftColor: theme.accent },
    pressed: { backgroundColor: theme.surfaceSoft },
    rowBody: {
      flex: 1,
      minWidth: 0,
      gap: 4,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderColor: theme.border
    },
    rowLine: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 },
    rowName: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.ink },
    rowTime: { fontSize: 12, color: theme.ink2, fontVariant: ['tabular-nums'] },
    rowPreview: { flex: 1, fontSize: 14, lineHeight: 20, color: theme.ink2 },
    status: { flexDirection: 'row', gap: 4, alignItems: 'center', flexShrink: 1 },
    needs: { color: theme.accent, fontSize: 13, fontWeight: '600', flexShrink: 1 },
    active: { color: theme.online, fontSize: 13, fontWeight: '600' },
    unread: {
      height: 8,
      width: 8,
      borderRadius: 4,
      backgroundColor: theme.accent,
      marginLeft: 'auto'
    }
  })
}
