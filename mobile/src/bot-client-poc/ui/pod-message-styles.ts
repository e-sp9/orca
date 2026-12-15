import { useMemo } from 'react'
import { StyleSheet } from 'react-native'
import { usePodTheme, type PodTheme } from './pod-theme'

export function usePodMessageStyles() {
  const theme = usePodTheme()
  return useMemo(() => createPodMessageStyles(theme), [theme])
}

/** Bot bubbles, document cards and prompt cards share one column, so a run of them lines up. */
export const POD_BOT_COLUMN = '100%'

export function createPodMessageStyles(theme: PodTheme) {
  return StyleSheet.create({
    // Close within one side's run, clearly apart where the turn passes, and room around a time line.
    gapNone: { marginTop: 0 },
    gapGroup: { marginTop: 8 },
    gapTurn: { marginTop: 20 },
    itemHeading: { color: theme.ink2, fontSize: 12, lineHeight: 16, marginBottom: 4 },
    timeLabel: {
      alignSelf: 'center',
      color: theme.ink3,
      fontSize: 12,
      lineHeight: 16,
      letterSpacing: 0.2,
      paddingTop: 18,
      paddingBottom: 16,
      fontVariant: ['tabular-nums']
    },
    /** Behind the row a search stopped on: a soft band a little wider than the row, so the bubble
     *  or card itself keeps its own colours. */
    searchHit: {
      position: 'absolute',
      left: -8,
      right: -8,
      top: -5,
      bottom: -5,
      borderRadius: 24,
      backgroundColor: theme.searchHit
    },
    botBubble: { width: POD_BOT_COLUMN },
    author: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 9 },
    authorName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: theme.ink },
    authorTime: { fontSize: 12, color: theme.ink2, fontVariant: ['tabular-nums'] },
    userBubble: {
      alignSelf: 'flex-end',
      maxWidth: '80%',
      backgroundColor: theme.userBubble,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 9,
      borderRadius: 16,
      borderBottomRightRadius: 4
    },
    userText: {
      color: theme.userText,
      fontSize: 15.5,
      lineHeight: 22,
      letterSpacing: 0.15,
      includeFontPadding: false
    },
    caret: { color: theme.ink3 },
    alignEnd: { alignSelf: 'flex-end' },
    alignStart: { alignSelf: 'flex-start' },
    fileCard: {
      alignSelf: 'flex-start',
      width: POD_BOT_COLUMN,
      maxWidth: 380,
      minHeight: 60,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.cardBorder,
      borderRadius: 18,
      paddingHorizontal: 12,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12
    },
    fileCardPressed: { backgroundColor: theme.surfaceSoft },
    fileIcon: {
      width: 34,
      height: 40,
      borderRadius: 9,
      backgroundColor: theme.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center'
    },
    fileBody: { flex: 1, minWidth: 0 },
    fileTitle: {
      color: theme.ink,
      fontSize: 15,
      fontWeight: '500',
      lineHeight: 20,
      includeFontPadding: false
    },
    fileMeta: {
      color: theme.ink3,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 1,
      includeFontPadding: false
    }
  })
}
