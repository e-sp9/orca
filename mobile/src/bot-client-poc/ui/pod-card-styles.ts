// Styles for the cards a bot asks through: one thin line around a card, thin lines between its
// sections, small keys before its choices and compact buttons at its foot. A card waiting on you
// is trimmed to its question and choices (every tappable row is still a thumb tall); a settled one
// folds to a calm, lineless summary.
import { useMemo } from 'react'
import { Platform, StyleSheet } from 'react-native'
import { POD_BOT_COLUMN } from './pod-message-styles'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

export function usePodCardStyles() {
  const theme = usePodTheme()
  return useMemo(() => createPodCardStyles(theme), [theme])
}

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** Rows inside a card reach a little past its padding, so their pressed fill has room. */
const ROW_BLEED = 8

export function createPodCardStyles(theme: PodTheme) {
  return StyleSheet.create({
    card: {
      alignSelf: 'flex-start',
      width: POD_BOT_COLUMN,
      maxWidth: 440,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.cardBorder,
      borderRadius: 20,
      overflow: 'hidden'
    },
    /** The A/B/C card's own padding; its rows carry the room below the last one. */
    askBody: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
    /** A Bot item's number and title: one quiet line above its question. */
    cardContext: {
      fontSize: 12,
      fontWeight: '500',
      color: theme.ink3,
      lineHeight: 16,
      marginBottom: 6,
      includeFontPadding: false
    },
    waitingHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
    waitingText: { fontSize: 12, fontWeight: '600', color: theme.ink2 },
    itemContext: { marginBottom: 10 },
    itemImages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    /** One thin line: between a card's sections, and between the questions of one card. */
    divider: { height: 1, backgroundColor: theme.border },
    questionDivider: { height: 1, backgroundColor: theme.border, marginTop: 4, marginBottom: 10 },
    cardHeader: { fontSize: 11.5, fontWeight: '600', color: theme.ink3, marginBottom: 2 },
    cardQuestion: {
      fontSize: 15.5,
      fontWeight: '600',
      color: theme.ink,
      lineHeight: 22,
      marginBottom: 2,
      includeFontPadding: false
    },
    choice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      minHeight: POD_MIN_TAP_TARGET,
      paddingHorizontal: ROW_BLEED,
      paddingVertical: 11,
      marginHorizontal: -ROW_BLEED,
      borderRadius: 12
    },
    choicePressed: { backgroundColor: theme.surfaceSoft },
    choicePicked: { backgroundColor: theme.surfaceSoft },
    choiceKey: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.cardBorder,
      backgroundColor: theme.choiceKey,
      alignItems: 'center',
      justifyContent: 'center'
    },
    choiceKeyPicked: { backgroundColor: theme.pillButton, borderColor: theme.pillButton },
    choiceKeyText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: theme.ink2,
      lineHeight: 15,
      includeFontPadding: false
    },
    choiceKeyTextPicked: { color: theme.pillButtonText },
    choiceBody: { flex: 1, minWidth: 0 },
    choiceLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
    choiceLabel: {
      flexShrink: 1,
      fontSize: 15,
      color: theme.ink,
      lineHeight: 22,
      includeFontPadding: false
    },
    choiceLabelPicked: { fontWeight: '600' },
    choiceDesc: { fontSize: 12.5, lineHeight: 18, color: theme.ink2, marginTop: 1 },
    recommended: {
      backgroundColor: theme.badgeBg,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 1
    },
    recommendedText: { fontSize: 10.5, fontWeight: '600', color: theme.badgeText },
    /** "その他を入力…": the last, quiet row of a question that also takes typed words. */
    otherLabel: {
      flexShrink: 1,
      fontSize: 15,
      color: theme.ink3,
      lineHeight: 22,
      includeFontPadding: false
    },
    /** The same row once tapped: its field, centred on the key. */
    otherOpen: { alignItems: 'center', paddingVertical: 4 },
    otherField: {
      flex: 1,
      minWidth: 0,
      minHeight: POD_MIN_TAP_TARGET,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: theme.surfaceSoft,
      color: theme.ink,
      fontSize: 15
    },
    placeholder: { color: theme.ink3 },
    /** Shown once something is picked or typed: what is chosen, and a compact way to send it. */
    askFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingTop: 2,
      paddingBottom: 6
    },
    askHint: { flexShrink: 1, fontSize: 12.5, color: theme.ink3, lineHeight: 17 },
    promptNotice: { fontSize: 13.5, fontWeight: '600', color: theme.ink, marginVertical: 4 },
    actionTarget: {
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      maxWidth: '100%',
      justifyContent: 'center'
    },
    pillDisabled: { opacity: 0.5 },
    compactPill: {
      backgroundColor: theme.pillButton,
      borderRadius: 999,
      paddingHorizontal: 16,
      minHeight: 36,
      justifyContent: 'center'
    },
    compactPillText: { color: theme.pillButtonText, fontSize: 13.5, fontWeight: '600' },
    /** An approval: one line of head, thin lines between its sections, actions at the foot. */
    approvalHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      minHeight: 42
    },
    approvalKind: {
      flexShrink: 0,
      fontSize: 13,
      fontWeight: '600',
      color: theme.ink2,
      includeFontPadding: false
    },
    approvalTool: {
      flex: 1,
      minWidth: 0,
      fontSize: 12,
      color: theme.ink3,
      fontFamily: MONO,
      includeFontPadding: false
    },
    approvalSpacer: { flex: 1 },
    approvalState: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
    approvalStateDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent },
    approvalStateText: { fontSize: 11.5, fontWeight: '500', color: theme.ink3 },
    approvalSection: { paddingHorizontal: 14, paddingVertical: 11 },
    approvalTitle: {
      fontSize: 15.5,
      fontWeight: '600',
      color: theme.ink,
      lineHeight: 22,
      includeFontPadding: false
    },
    approvalDescription: { marginTop: 6 },
    /** A command or a tool's input, exactly as it will run: monospace, scrolling sideways. */
    approvalCode: { paddingHorizontal: 14, paddingVertical: 11 },
    approvalCodeText: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.ink,
      fontFamily: MONO,
      includeFontPadding: false
    },
    approvalFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: 4,
      paddingLeft: 10,
      paddingRight: 10,
      paddingVertical: 6
    },
    declineField: {
      marginHorizontal: 14,
      marginTop: 10,
      minHeight: 40,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: theme.surfaceSoft,
      color: theme.ink,
      fontSize: 15
    },
    textButton: { paddingHorizontal: 10 },
    textButtonText: { color: theme.ink2, fontSize: 13.5, fontWeight: '500' },
    /** A settled card: a calm fill with no line, folded to a heading and a line or two. */
    settled: {
      alignSelf: 'flex-start',
      width: POD_BOT_COLUMN,
      maxWidth: 440,
      backgroundColor: theme.summaryCard,
      borderRadius: 16,
      overflow: 'hidden'
    },
    settledHead: {
      minHeight: POD_MIN_TAP_TARGET,
      paddingHorizontal: 12,
      paddingVertical: 9,
      justifyContent: 'center'
    },
    settledHeadPressed: { backgroundColor: theme.surfaceHover },
    settledTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    settledHeading: {
      flexShrink: 1,
      fontSize: 13.5,
      fontWeight: '600',
      color: theme.ink,
      lineHeight: 19,
      includeFontPadding: false
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      paddingHorizontal: 7,
      paddingVertical: 2,
      flexShrink: 0,
      backgroundColor: theme.answeredBg
    },
    statusDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.answeredText },
    statusText: {
      fontSize: 10.5,
      fontWeight: '600',
      lineHeight: 14,
      color: theme.answeredText,
      includeFontPadding: false
    },
    settledChevron: { marginLeft: 'auto', paddingLeft: 4 },
    settledChevronOpen: { transform: [{ rotate: '180deg' }] },
    settledLine: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.ink2,
      marginTop: 2,
      includeFontPadding: false
    },
    settledBody: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
    settledSection: { paddingHorizontal: 12, paddingVertical: 10 }
  })
}
