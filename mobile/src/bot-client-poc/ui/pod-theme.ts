import { createContext, useContext } from 'react'

export type PodThemeMode = 'light' | 'dark'

export type PodTheme = {
  mode: PodThemeMode
  bg: string
  sidebar: string
  surface: string
  surfaceSoft: string
  botBubble: string
  card: string
  cardBorder: string
  summaryCard: string
  choiceKey: string
  surfaceHover: string
  floating: string
  floatingBorder: string
  userBubble: string
  userText: string
  tint: string
  onTint: string
  star: string
  onStar: string
  ink: string
  ink2: string
  ink3: string
  border: string
  borderStrong: string
  accent: string
  statusAccent: string
  accentSoft: string
  onAccent: string
  danger: string
  onDanger: string
  online: string
  onOnline: string
  badgeBg: string
  badgeText: string
  pillButton: string
  pillButtonText: string
  pillSecondary: string
  pillSecondaryText: string
  backdrop: string
  answeredBg: string
  answeredText: string
  codeBg: string
  inlineCodeBg: string
  chipBg: string
  quoteBar: string
  rule: string
  bullet: string
  tableHeadBg: string
  tableLine: string
  popover: string
  popoverBorder: string
  group: string
  groupBorder: string
  groupLine: string
  switchOff: string
  switchKnob: string
  searchHit: string
}

export const SABO_BLACK = '#0A0B0E'
function palette(
  mode: PodThemeMode,
  bg: string,
  ink: string,
  dim: string,
  soft: string,
  line: string,
  accent: string,
  onAccent: string,
  accentSoft: string,
  online: string,
  danger: string
): PodTheme {
  const dark = mode === 'dark'
  return {
    mode,
    bg,
    ink,
    ink2: dim,
    ink3: dim,
    sidebar: bg,
    surface: bg,
    surfaceSoft: soft,
    botBubble: bg,
    card: bg,
    cardBorder: line,
    summaryCard: soft,
    choiceKey: soft,
    surfaceHover: accentSoft,
    floating: bg,
    floatingBorder: line,
    userBubble: soft,
    userText: ink,
    tint: accent,
    onTint: onAccent,
    star: accent,
    onStar: onAccent,
    border: line,
    borderStrong: line,
    accent,
    statusAccent: accent,
    accentSoft,
    onAccent,
    danger,
    onDanger: dark ? bg : '#FFFFFF',
    online,
    onOnline: dark ? bg : '#FFFFFF',
    badgeBg: soft,
    badgeText: ink,
    pillButton: accent,
    pillButtonText: onAccent,
    pillSecondary: soft,
    pillSecondaryText: ink,
    backdrop: dark ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.32)',
    answeredBg: soft,
    answeredText: dim,
    codeBg: soft,
    inlineCodeBg: soft,
    chipBg: soft,
    quoteBar: line,
    rule: line,
    bullet: accent,
    tableHeadBg: soft,
    tableLine: line,
    popover: bg,
    popoverBorder: line,
    group: bg,
    groupBorder: line,
    groupLine: line,
    switchOff: dim,
    switchKnob: dark ? bg : '#FFFFFF',
    searchHit: accentSoft
  }
}
export const POD_LIGHT = palette(
  'light',
  '#FFFFFF',
  '#101521',
  '#536075',
  '#F0F4F9',
  '#D9DFE9',
  '#184CD5',
  '#FFFFFF',
  '#E9F0FF',
  '#116B59',
  '#B42318'
)
export const POD_DARK = palette(
  'dark',
  '#0E1117',
  '#F5F7FD',
  '#ABB6C9',
  '#1B222E',
  '#303948',
  '#90B6FF',
  '#0C1A32',
  '#172B50',
  '#7CE1C0',
  '#FF958B'
)

export function podTheme(mode: PodThemeMode): PodTheme {
  return mode === 'dark' ? POD_DARK : POD_LIGHT
}

export const PodThemeContext = createContext<PodTheme>(POD_LIGHT)

export function usePodTheme(): PodTheme {
  return useContext(PodThemeContext)
}

export function podOutline(theme: PodTheme) {
  return { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border }
}

/** Two panes from this width up: a Fold's inner screen, a tablet, a landscape phone. */
export const POD_TWO_PANE_MIN_WIDTH = 700
export const POD_LIST_PANE_WIDTH = 300
/** The chat's column never runs wider than this, so lines stay readable on a tablet. */
export const POD_CHAT_MAX_WIDTH = 720
/** The smallest comfortable touch target (Material 48dp, Apple 44pt). */
export const POD_TOUCH = 44
export const POD_MIN_TAP_TARGET = process.env.EXPO_OS === 'ios' ? POD_TOUCH : 48
