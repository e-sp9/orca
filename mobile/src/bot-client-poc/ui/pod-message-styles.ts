// Shared styles for the chat's bubbles and cards.
import { useMemo } from 'react'
import { Platform, StyleSheet } from 'react-native'
import { usePodTheme, type PodTheme } from './pod-theme'

export function usePodMessageStyles() {
  const theme = usePodTheme()
  return useMemo(() => createPodMessageStyles(theme), [theme])
}

export function createPodMessageStyles(theme: PodTheme) {
  return StyleSheet.create({
    botBubble: {
      alignSelf: 'flex-start',
      maxWidth: '86%',
      backgroundColor: theme.surfaceSoft,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 19
    },
    userBubble: {
      alignSelf: 'flex-end',
      maxWidth: '80%',
      backgroundColor: theme.userBubble,
      paddingHorizontal: 15,
      paddingVertical: 10,
      borderRadius: 20,
      marginVertical: 4
    },
    botText: { color: theme.ink, fontSize: 14, lineHeight: 21 },
    userText: { color: theme.userText, fontSize: 14, lineHeight: 20 },
    caret: { color: theme.ink3 },
    typing: { paddingVertical: 8 },
    alignEnd: { alignSelf: 'flex-end' },
    alignStart: { alignSelf: 'flex-start' },
    imageWrap: {
      maxWidth: 220,
      borderRadius: 16,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      marginTop: 4
    },
    image: { width: 220, height: 140 },
    imagePlaceholder: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: theme.surfaceSoft
    },
    imageName: { color: theme.ink2, fontSize: 12, flexShrink: 1 },
    fileCard: {
      alignSelf: 'flex-start',
      width: '100%',
      maxWidth: 320,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 16,
      paddingHorizontal: 13,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11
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
    fileTitle: { color: theme.ink, fontSize: 13.5, fontWeight: '600' },
    fileMeta: { color: theme.ink3, fontSize: 11, marginTop: 2 },
    card: {
      alignSelf: 'flex-start',
      width: '100%',
      maxWidth: 420,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 18,
      padding: 13,
      gap: 4
    },
    cardMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4
    },
    cardRef: { fontSize: 10.5, color: theme.ink3 },
    itemHead: { gap: 6, marginBottom: 6 },
    itemTitle: { fontSize: 12, fontWeight: '600', color: theme.ink2 },
    itemContext: { fontSize: 12.5, lineHeight: 18, color: theme.ink2 },
    itemImages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tagRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    tagDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent },
    tagPending: { fontSize: 10.5, fontWeight: '600', color: theme.accent },
    tagAnswered: {
      backgroundColor: theme.answeredBg,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2
    },
    tagAnsweredText: { fontSize: 10.5, fontWeight: '600', color: theme.answeredText },
    question: { gap: 6 },
    cardHeader: { fontSize: 11, fontWeight: '600', color: theme.ink3 },
    cardQuestion: {
      fontSize: 14,
      fontWeight: '500',
      color: theme.ink,
      lineHeight: 20,
      marginBottom: 4
    },
    choices: { gap: 6 },
    choice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: 'transparent'
    },
    choicePicked: { backgroundColor: theme.surfaceSoft, borderColor: theme.ink },
    choiceDimmed: { opacity: 0.42 },
    choiceKey: {
      width: 24,
      height: 24,
      borderRadius: 7,
      backgroundColor: theme.badgeBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1
    },
    choiceKeyPicked: { backgroundColor: theme.pillButton },
    choiceKeyText: { fontSize: 11.5, fontWeight: '600', color: theme.badgeText },
    choiceKeyTextPicked: { color: theme.pillButtonText },
    choiceBody: { flex: 1 },
    choiceLabel: { fontSize: 13.5, color: theme.ink, lineHeight: 19 },
    choiceLabelPicked: { fontWeight: '600' },
    choiceDesc: { fontSize: 12, color: theme.ink3, marginTop: 2 },
    recommended: { fontSize: 10, fontWeight: '600', color: theme.ink2 },
    freeText: {
      marginTop: 6,
      minHeight: 38,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: theme.surfaceSoft,
      color: theme.ink,
      fontSize: 13.5
    },
    placeholder: { color: theme.ink3 },
    draftHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
    draftHeadText: { fontSize: 12, color: theme.ink2, fontWeight: '600' },
    draftTitle: { fontSize: 14, fontWeight: '600', color: theme.ink, marginBottom: 6 },
    draftBody: {
      fontSize: 12.5,
      lineHeight: 18,
      color: theme.ink,
      backgroundColor: theme.surfaceSoft,
      borderRadius: 10,
      padding: 10,
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' })
    },
    declineBox: { gap: 8 },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 10
    },
    primaryPill: {
      alignSelf: 'flex-end',
      backgroundColor: theme.pillButton,
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 8,
      marginTop: 6
    },
    primaryPillText: { color: theme.pillButtonText, fontSize: 13, fontWeight: '600' },
    secondaryPill: {
      backgroundColor: theme.pillSecondary,
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 8,
      marginTop: 6
    },
    secondaryPillText: { color: theme.pillSecondaryText, fontSize: 13, fontWeight: '600' }
  })
}
