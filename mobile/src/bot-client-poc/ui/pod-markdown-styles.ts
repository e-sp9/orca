// How a bot's Markdown reads: Japanese body text at 16 / 25 (about 1.56, the room Japanese needs
// to breathe), headings a step or two up at most, grey list numbers on a hanging indent, and code,
// tables and quotes on calm surfaces. `card` is the same set a size down, for text inside a card.
import { useMemo } from 'react'
import { Platform, StyleSheet } from 'react-native'
import { usePodTheme, type PodTheme } from './pod-theme'

export type PodMarkdownTone = 'bubble' | 'card'

export const POD_MONO = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** Sizes and the room between blocks, per tone. */
export type PodMarkdownMetrics = {
  fontSize: number
  lineHeight: number
  letterSpacing: number
  /** Between paragraphs, and around a list. */
  paragraphGap: number
  /** Between list items (nested lists a little closer). */
  itemGap: number
  nestedItemGap: number
  /** Above and below a heading. */
  headingTop: number
  headingBottom: number
  /** Around code, tables, quotes and rules. */
  blockGap: number
  /** A numbered item's number column, and the gap before its words (the hanging indent). */
  numberWidth: number
  bulletWidth: number
  markerGap: number
}

export const POD_MARKDOWN_METRICS: Record<PodMarkdownTone, PodMarkdownMetrics> = {
  bubble: {
    fontSize: 16,
    lineHeight: 25,
    letterSpacing: 0.2,
    paragraphGap: 10,
    itemGap: 8,
    nestedItemGap: 6,
    headingTop: 16,
    headingBottom: 6,
    blockGap: 12,
    numberWidth: 17,
    bulletWidth: 14,
    markerGap: 6
  },
  card: {
    fontSize: 14,
    lineHeight: 22,
    letterSpacing: 0.15,
    paragraphGap: 8,
    itemGap: 6,
    nestedItemGap: 4,
    headingTop: 12,
    headingBottom: 4,
    blockGap: 10,
    numberWidth: 15,
    bulletWidth: 12,
    markerGap: 6
  }
}

/** Android's extra font padding off, so lines sit evenly and the line height is what it says. */
const TIGHT = { includeFontPadding: false } as const

export function usePodMarkdownStyles(tone: PodMarkdownTone) {
  const theme = usePodTheme()
  return useMemo(() => createPodMarkdownStyles(theme, tone), [theme, tone])
}

export function createPodMarkdownStyles(theme: PodTheme, tone: PodMarkdownTone) {
  const m = POD_MARKDOWN_METRICS[tone]
  const ink = tone === 'bubble' ? theme.ink : theme.ink2
  const scale = m.fontSize / 16
  const heading = (size: number, line: number, color = theme.ink) => ({
    ...TIGHT,
    color,
    fontSize: Math.round(size * scale * 2) / 2,
    lineHeight: Math.round(line * scale),
    letterSpacing: m.letterSpacing,
    fontWeight: '700' as const
  })
  return StyleSheet.create({
    root: { alignSelf: 'stretch' },
    text: {
      ...TIGHT,
      color: ink,
      fontSize: m.fontSize,
      lineHeight: m.lineHeight,
      letterSpacing: m.letterSpacing
    },
    quoteText: { color: theme.ink2 },
    h1: heading(20, 29),
    h2: heading(18, 27),
    h3: heading(16.5, 25),
    h4: heading(15, 23, theme.ink2),
    strong: { fontWeight: '700', color: theme.ink },
    em: { fontStyle: 'italic' },
    del: { textDecorationLine: 'line-through', color: theme.ink3 },
    inlineCode: {
      fontFamily: POD_MONO,
      fontSize: m.fontSize - 1.5,
      letterSpacing: 0,
      color: theme.ink,
      backgroundColor: theme.inlineCodeBg
    },
    link: { color: theme.ink, textDecorationLine: 'underline' },
    itemChip: { color: theme.ink, fontWeight: '600', backgroundColor: theme.chipBg },
    fileChip: { color: theme.ink2, fontWeight: '500', backgroundColor: theme.chipBg },
    caret: { color: theme.ink3 },
    itemRow: { flexDirection: 'row', alignItems: 'flex-start' },
    itemBody: { flex: 1, minWidth: 0 },
    number: {
      ...TIGHT,
      color: theme.ink3,
      fontSize: m.fontSize,
      lineHeight: m.lineHeight,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
      marginRight: m.markerGap
    },
    bulletCol: { width: m.bulletWidth, height: m.lineHeight, marginRight: m.markerGap },
    bulletDot: {
      position: 'absolute',
      left: 2,
      top: (m.lineHeight - 5.5) / 2,
      width: 5.5,
      height: 5.5,
      borderRadius: 3,
      backgroundColor: theme.ink3
    },
    bulletRing: {
      position: 'absolute',
      left: 2,
      top: (m.lineHeight - 6) / 2,
      width: 6,
      height: 6,
      borderRadius: 3,
      borderWidth: 1.25,
      borderColor: theme.ink3
    },
    bulletDash: {
      position: 'absolute',
      left: 1,
      top: (m.lineHeight - 1.5) / 2,
      width: 7,
      height: 1.5,
      borderRadius: 1,
      backgroundColor: theme.ink3
    },
    taskCol: {
      width: 17,
      height: m.lineHeight,
      marginRight: m.markerGap + 2,
      justifyContent: 'center'
    },
    taskBox: {
      width: 17,
      height: 17,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: theme.ink3,
      alignItems: 'center',
      justifyContent: 'center'
    },
    taskBoxDone: { backgroundColor: theme.ink2, borderColor: theme.ink2 },
    taskDoneText: { color: theme.ink3 },
    quote: { flexDirection: 'row' },
    quoteBar: { width: 3, borderRadius: 2, backgroundColor: theme.quoteBar, marginRight: 12 },
    quoteBody: { flex: 1, minWidth: 0, paddingVertical: 1 },
    rule: { height: 1, backgroundColor: theme.rule, marginVertical: 4 },
    codeBox: {
      backgroundColor: theme.codeBg,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.codeBorder,
      borderRadius: 12,
      overflow: 'hidden'
    },
    codeHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: 14,
      paddingRight: 4,
      minHeight: 34
    },
    codeLang: {
      ...TIGHT,
      flexShrink: 1,
      minWidth: 0,
      color: theme.ink3,
      fontSize: 12,
      lineHeight: 16,
      fontFamily: POD_MONO,
      letterSpacing: 0.2
    },
    copyButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      minHeight: 34,
      borderRadius: 10
    },
    copyButtonPressed: { backgroundColor: theme.surfaceHover },
    copyText: { ...TIGHT, color: theme.ink3, fontSize: 12, lineHeight: 16 },
    codeScroll: { paddingHorizontal: 14, paddingBottom: 12 },
    codeText: {
      ...TIGHT,
      color: theme.ink,
      fontFamily: POD_MONO,
      fontSize: 13.5,
      lineHeight: 21,
      letterSpacing: 0
    },
    table: {
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.codeBorder,
      borderRadius: 12,
      overflow: 'hidden',
      backgroundColor: theme.codeBg
    },
    tableRow: { flexDirection: 'row' },
    tableHead: { backgroundColor: theme.tableHeadBg },
    tableRowLine: {
      borderTopWidth: StyleSheet.hairlineWidth * 2,
      borderTopColor: theme.codeBorder
    },
    tableCell: { paddingHorizontal: 12, paddingVertical: 9 },
    tableCellLine: {
      borderLeftWidth: StyleSheet.hairlineWidth * 2,
      borderLeftColor: theme.codeBorder
    },
    tableText: {
      ...TIGHT,
      color: theme.ink,
      fontSize: 14,
      lineHeight: 21,
      letterSpacing: 0.1
    },
    tableHeadText: { fontWeight: '700' }
  })
}

export type PodMarkdownStyles = ReturnType<typeof createPodMarkdownStyles>
