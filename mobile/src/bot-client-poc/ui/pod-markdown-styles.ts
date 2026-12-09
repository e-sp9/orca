// How a bot's Markdown reads: Japanese body text at 15.5 / 23 (about 1.48: room enough for a long
// reply to breathe, without an everyday bubble taking over the screen), headings a step or two up
// at most, grey list marks on a hanging indent, inline code a little smaller on a faint tint, and
// code, tables and quotes on calm surfaces. `card` is the same set a size down, for text inside a
// card, where headings stay close to the body size so a plan never shouts over its card.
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
  /** Inline code: a step under the body, so it never stands out as a block in Japanese text. */
  codeSize: number
  /** Font size and line height of h1 to h4. */
  headings: readonly [number, number][]
}

export const POD_MARKDOWN_METRICS: Record<PodMarkdownTone, PodMarkdownMetrics> = {
  bubble: {
    fontSize: 15.5,
    lineHeight: 23,
    letterSpacing: 0.15,
    paragraphGap: 9,
    itemGap: 7,
    nestedItemGap: 5,
    headingTop: 16,
    headingBottom: 7,
    blockGap: 12,
    numberWidth: 17,
    bulletWidth: 16,
    markerGap: 6,
    codeSize: 13.5,
    headings: [
      [19.5, 28],
      [17.5, 26],
      [16, 24],
      [15, 23]
    ]
  },
  card: {
    fontSize: 14,
    lineHeight: 21,
    letterSpacing: 0.1,
    paragraphGap: 7,
    itemGap: 5,
    nestedItemGap: 3,
    headingTop: 12,
    headingBottom: 4,
    blockGap: 10,
    numberWidth: 15,
    bulletWidth: 14,
    markerGap: 6,
    codeSize: 12.5,
    headings: [
      [15, 22],
      [14.5, 21],
      [14, 21],
      [14, 21]
    ]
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
  const heading = (level: number, color = theme.ink) => ({
    ...TIGHT,
    color,
    fontSize: m.headings[level - 1]![0],
    lineHeight: m.headings[level - 1]![1],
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
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4, theme.ink2),
    strong: { fontWeight: '700', color: theme.ink },
    em: { fontStyle: 'italic' },
    del: { textDecorationLine: 'line-through', color: theme.ink3 },
    inlineCode: {
      fontFamily: POD_MONO,
      fontSize: m.codeSize,
      letterSpacing: 0,
      color: theme.ink,
      backgroundColor: theme.inlineCodeBg
    },
    link: { color: theme.ink, textDecorationLine: 'underline' },
    /** A link on a line of its own: its mark, then the words in the room that is left (the bubble
     *  has a width of its own whenever it holds one: podMarkdownIsWide). */
    linkRow: { flexDirection: 'row', alignItems: 'flex-start' },
    linkRowMark: { height: m.lineHeight, justifyContent: 'center', marginRight: 5 },
    linkRowText: { flex: 1, minWidth: 0 },
    itemChip: { color: theme.ink, fontWeight: '600', backgroundColor: theme.chipBg },
    fileChip: { color: theme.ink2, fontWeight: '500', backgroundColor: theme.chipBg },
    caret: { color: theme.ink3 },
    itemRow: { flexDirection: 'row', alignItems: 'flex-start' },
    itemBody: { flex: 1, minWidth: 0 },
    number: {
      ...TIGHT,
      flexShrink: 0,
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
      left: 5,
      top: (m.lineHeight - 5) / 2,
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: theme.bullet
    },
    /** A nested list's dot: the same quiet grey, a little smaller. */
    bulletSmall: {
      position: 'absolute',
      left: 5,
      top: (m.lineHeight - 4) / 2,
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.bullet
    },
    bulletDash: {
      position: 'absolute',
      left: 3,
      top: (m.lineHeight - 1.5) / 2,
      width: 7,
      height: 1.5,
      borderRadius: 1,
      backgroundColor: theme.bullet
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
      borderWidth: 1,
      borderColor: theme.tableLine,
      borderRadius: 12,
      overflow: 'hidden'
    },
    codeHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: 12,
      paddingRight: 2,
      minHeight: 32
    },
    codeLang: {
      ...TIGHT,
      flexShrink: 1,
      minWidth: 0,
      color: theme.ink3,
      fontSize: 11.5,
      lineHeight: 16,
      fontFamily: POD_MONO,
      letterSpacing: 0.2
    },
    copyButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      minHeight: 32,
      borderRadius: 9
    },
    copyButtonPressed: { backgroundColor: theme.surfaceHover },
    copyText: { ...TIGHT, color: theme.ink3, fontSize: 11.5, lineHeight: 16 },
    codeScroll: { paddingHorizontal: 12, paddingTop: 1, paddingBottom: 11 },
    /** Over the code's right edge while more of it lies that way. */
    codeFade: { position: 'absolute', top: 0, right: 0, bottom: 0 },
    codeText: {
      ...TIGHT,
      color: theme.ink,
      fontFamily: POD_MONO,
      fontSize: 13,
      lineHeight: 20,
      letterSpacing: 0
    },
    // A table is ruled between its rows only: no grid, a faint line around it and a faint head.
    table: {
      borderWidth: 1,
      borderColor: theme.tableLine,
      borderRadius: 10,
      overflow: 'hidden'
    },
    tableRow: { flexDirection: 'row' },
    tableHead: { backgroundColor: theme.tableHeadBg },
    tableRowLine: { borderTopWidth: 1, borderTopColor: theme.tableLine },
    tableCell: { paddingHorizontal: 12, paddingVertical: 8 },
    tableText: {
      ...TIGHT,
      color: theme.ink,
      fontSize: 14,
      lineHeight: 20,
      letterSpacing: 0.1
    },
    tableHeadText: { fontSize: 12.5, fontWeight: '600', color: theme.ink2 }
  })
}

export type PodMarkdownStyles = ReturnType<typeof createPodMarkdownStyles>
