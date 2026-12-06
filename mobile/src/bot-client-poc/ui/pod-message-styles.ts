// Shared styles for the chat's bubbles and cards: soft grey bot bubbles, ink user bubbles, and white
// hairline cards with generous rows (every tappable row is at least a thumb tall).
import { useMemo } from 'react'
import { Platform, StyleSheet } from 'react-native'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

export function usePodMessageStyles() {
  const theme = usePodTheme()
  return useMemo(() => createPodMessageStyles(theme), [theme])
}

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' })

export function createPodMessageStyles(theme: PodTheme) {
  return StyleSheet.create({
    // Close within one side's run, clearly apart where the turn passes, and room around a time line.
    gapNone: { marginTop: 0 },
    gapGroup: { marginTop: 6 },
    gapTurn: { marginTop: 18 },
    timeLabel: {
      alignSelf: 'center',
      color: theme.ink3,
      fontSize: 12,
      lineHeight: 16,
      letterSpacing: 0.2,
      paddingTop: 20,
      paddingBottom: 18,
      fontVariant: ['tabular-nums']
    },
    botBubble: {
      alignSelf: 'flex-start',
      maxWidth: '90%',
      backgroundColor: theme.surfaceSoft,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 13,
      borderRadius: 20
    },
    /** A reply with code or a table takes the full width, so those blocks scroll inside it. */
    botBubbleWide: { width: '90%' },
    userBubble: {
      alignSelf: 'flex-end',
      maxWidth: '84%',
      backgroundColor: theme.userBubble,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 22
    },
    userText: {
      color: theme.userText,
      fontSize: 16,
      lineHeight: 24,
      letterSpacing: 0.2,
      includeFontPadding: false
    },
    caret: { color: theme.ink3 },
    typing: {
      flexDirection: 'row',
      gap: 5,
      paddingTop: 15,
      paddingBottom: 15,
      paddingHorizontal: 16
    },
    typingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.ink3 },
    alignEnd: { alignSelf: 'flex-end' },
    alignStart: { alignSelf: 'flex-start' },
    fileCard: {
      alignSelf: 'flex-start',
      width: '100%',
      maxWidth: 340,
      minHeight: 64,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12
    },
    fileIcon: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: theme.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center'
    },
    fileBody: { flex: 1, minWidth: 0 },
    fileTitle: { color: theme.ink, fontSize: 15, fontWeight: '500', lineHeight: 20 },
    fileMeta: { color: theme.ink3, fontSize: 12, marginTop: 2 },
    card: {
      alignSelf: 'flex-start',
      width: '100%',
      maxWidth: 440,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 22,
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 12
    },
    cardHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      marginBottom: 8
    },
    cardHeadTitle: {
      flex: 1,
      minWidth: 0,
      fontSize: 12.5,
      fontWeight: '600',
      color: theme.ink2,
      lineHeight: 17
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 3,
      flexShrink: 0
    },
    statusPending: { backgroundColor: theme.accentSoft },
    statusDone: { backgroundColor: theme.answeredBg },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusText: { fontSize: 11, fontWeight: '600', lineHeight: 15 },
    itemContext: { marginBottom: 12 },
    itemImages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    question: { marginBottom: 2 },
    questionGap: { marginTop: 12 },
    cardHeader: { fontSize: 11.5, fontWeight: '600', color: theme.ink3, marginBottom: 2 },
    cardQuestion: {
      fontSize: 16,
      fontWeight: '600',
      color: theme.ink,
      lineHeight: 23,
      marginBottom: 6
    },
    choices: { gap: 2 },
    choice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      minHeight: POD_TOUCH,
      paddingHorizontal: 8,
      paddingVertical: 9,
      marginHorizontal: -8,
      borderRadius: 14
    },
    choicePressed: { backgroundColor: theme.surfaceSoft },
    choicePicked: { backgroundColor: theme.surfaceSoft },
    choiceDimmed: { opacity: 0.42 },
    choiceKey: {
      width: 26,
      height: 26,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center'
    },
    choiceKeyPicked: { backgroundColor: theme.pillButton, borderColor: theme.pillButton },
    choiceKeyText: { fontSize: 12.5, fontWeight: '600', color: theme.ink2 },
    choiceKeyTextPicked: { color: theme.pillButtonText },
    choiceBody: { flex: 1, minWidth: 0, paddingTop: 1 },
    choiceLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
    choiceLabel: { flexShrink: 1, fontSize: 15, color: theme.ink, lineHeight: 22 },
    choiceLabelPicked: { fontWeight: '600' },
    choiceDesc: { fontSize: 12.5, lineHeight: 18, color: theme.ink3, marginTop: 1 },
    recommended: {
      backgroundColor: theme.badgeBg,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 1
    },
    recommendedText: { fontSize: 10.5, fontWeight: '600', color: theme.badgeText },
    freeText: {
      marginTop: 8,
      minHeight: POD_TOUCH,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: theme.surfaceSoft,
      color: theme.ink,
      fontSize: 15
    },
    placeholder: { color: theme.ink3 },
    draftKind: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
    draftKindText: { fontSize: 12.5, color: theme.ink2, fontWeight: '600' },
    draftTool: { flexShrink: 1, fontSize: 11.5, color: theme.ink3, fontFamily: MONO },
    draftTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: theme.ink,
      lineHeight: 22,
      marginBottom: 8
    },
    draftProse: {
      backgroundColor: theme.surfaceSoft,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      maxHeight: 214,
      overflow: 'hidden'
    },
    draftBody: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.ink,
      backgroundColor: theme.surfaceSoft,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: MONO
    },
    declineBox: { marginTop: 4 },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: 12
    },
    primaryPill: {
      alignSelf: 'flex-end',
      backgroundColor: theme.pillButton,
      borderRadius: 999,
      paddingHorizontal: 18,
      minHeight: 40,
      justifyContent: 'center',
      marginTop: 10
    },
    primaryPillText: { color: theme.pillButtonText, fontSize: 14, fontWeight: '600' },
    textButton: { paddingHorizontal: 12, minHeight: 40, justifyContent: 'center', marginTop: 10 },
    textButtonText: { color: theme.ink2, fontSize: 14, fontWeight: '500' },
    secondaryPill: {
      backgroundColor: theme.pillSecondary,
      borderRadius: 999,
      paddingHorizontal: 16,
      minHeight: 40,
      justifyContent: 'center',
      marginTop: 10
    },
    secondaryPillText: { color: theme.pillSecondaryText, fontSize: 14, fontWeight: '600' }
  })
}
