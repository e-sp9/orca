// PodChat's palette: a white canvas with monochrome ink (Light, the default) and its Dark twin, with
// colour left to the bots' glyphs and the orange Needs you mark. Kept apart from the official app's
// theme so PodChat's look never shifts with upstream restyles.
import { createContext, useContext } from 'react'
import { StyleSheet } from 'react-native'

export type PodThemeMode = 'light' | 'dark'

export type PodTheme = {
  mode: PodThemeMode
  /** The chat canvas, and the talk list on a phone. */
  bg: string
  /** The talk list beside a chat (two panes). */
  sidebar: string
  /** Cards and sheets. */
  surface: string
  /** Bot bubbles, inputs, quiet fills. */
  surfaceSoft: string
  /** Pressed and selected rows. */
  surfaceHover: string
  /** The floating circles, the bot pill and the composer: always opaque, so Android's elevation
   *  shadow never shows through. */
  floating: string
  floatingBorder: string
  userBubble: string
  userText: string
  ink: string
  ink2: string
  ink3: string
  border: string
  borderStrong: string
  /** Needs you: the one colour the chrome itself uses. */
  accent: string
  accentSoft: string
  onAccent: string
  online: string
  badgeBg: string
  badgeText: string
  pillButton: string
  pillButtonText: string
  pillSecondary: string
  pillSecondaryText: string
  backdrop: string
  answeredBg: string
  answeredText: string
  shadow: string
  /** Markdown inside a bot bubble: code blocks and tables sit on their own surface. */
  codeBg: string
  codeBorder: string
  /** Inline `code`, item / file chips. */
  inlineCodeBg: string
  chipBg: string
  /** A quote's left bar and a rule's line. */
  quoteBar: string
  rule: string
  tableHeadBg: string
}

export const POD_LIGHT: PodTheme = {
  mode: 'light',
  bg: '#FFFFFF',
  sidebar: '#F7F7F7',
  surface: '#FFFFFF',
  surfaceSoft: '#F2F2F2',
  surfaceHover: '#EAEAEA',
  floating: '#FFFFFF',
  floatingBorder: 'rgba(0,0,0,0.07)',
  userBubble: '#0E0E0E',
  userText: '#FFFFFF',
  ink: '#0E0E0E',
  ink2: '#5C5C5C',
  ink3: '#8A8A8A',
  border: '#EDEDED',
  borderStrong: '#E2E2E2',
  accent: '#E8650F',
  accentSoft: '#FDEFE5',
  onAccent: '#FFFFFF',
  online: '#16A34A',
  badgeBg: '#F2F2F2',
  badgeText: '#3C3C3C',
  pillButton: '#0E0E0E',
  pillButtonText: '#FFFFFF',
  pillSecondary: '#EFEFEF',
  pillSecondaryText: '#0E0E0E',
  backdrop: 'rgba(0,0,0,0.32)',
  answeredBg: '#F0F0F0',
  answeredText: '#5C5C5C',
  shadow: '#000000',
  codeBg: '#FAFAF9',
  codeBorder: '#E3E3E1',
  inlineCodeBg: '#E5E5E3',
  chipBg: '#E5E5E3',
  quoteBar: '#CFCFCC',
  rule: '#DCDCDA',
  tableHeadBg: '#F3F3F1'
}

// Dark keeps Light's restraint: near-black canvas, one step lighter surfaces, hairlines bright
// enough to see, and secondary text that still reads (ink3 is ~5.8:1 on the canvas).
export const POD_DARK: PodTheme = {
  mode: 'dark',
  bg: '#0B0B0C',
  sidebar: '#121213',
  surface: '#161618',
  surfaceSoft: '#232326',
  surfaceHover: '#2C2C30',
  floating: '#1D1D20',
  floatingBorder: 'rgba(255,255,255,0.13)',
  userBubble: '#F2F2F2',
  userText: '#0B0B0C',
  ink: '#F4F4F4',
  ink2: '#BDBDBD',
  ink3: '#8E8E8E',
  border: '#2A2A2E',
  borderStrong: '#3A3A3F',
  accent: '#FF8A3D',
  accentSoft: '#3B2414',
  onAccent: '#140A03',
  online: '#22C55E',
  badgeBg: '#2A2A2E',
  badgeText: '#E4E4E4',
  pillButton: '#F2F2F2',
  pillButtonText: '#0B0B0C',
  pillSecondary: '#2A2A2E',
  pillSecondaryText: '#F2F2F2',
  backdrop: 'rgba(0,0,0,0.62)',
  answeredBg: '#2A2A2E',
  answeredText: '#C9C9C9',
  shadow: '#000000',
  codeBg: '#161618',
  codeBorder: '#36363B',
  inlineCodeBg: '#34343A',
  chipBg: '#34343A',
  quoteBar: '#55555C',
  rule: '#3C3C42',
  tableHeadBg: '#1E1E21'
}

export function podTheme(mode: PodThemeMode): PodTheme {
  return mode === 'dark' ? POD_DARK : POD_LIGHT
}

export const PodThemeContext = createContext<PodTheme>(POD_LIGHT)

export function usePodTheme(): PodTheme {
  return useContext(PodThemeContext)
}

/** The floating circle / pill look: a soft drop shadow (elevation on Android) plus a hairline ring
 *  that carries the edge in Dark, where a shadow can't show. */
export function podFloatShadow(theme: PodTheme) {
  return {
    backgroundColor: theme.floating,
    shadowColor: theme.shadow,
    shadowOpacity: theme.mode === 'dark' ? 0.45 : 0.09,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    elevation: theme.mode === 'dark' ? 2 : 4,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.floatingBorder
  }
}

/** Two panes from this width up: a Fold's inner screen, a tablet, a landscape phone. */
export const POD_TWO_PANE_MIN_WIDTH = 700
export const POD_LIST_PANE_WIDTH = 300
/** The chat's column never runs wider than this, so lines stay readable on a tablet. */
export const POD_CHAT_MAX_WIDTH = 720
/** The smallest comfortable touch target (Material 48dp, Apple 44pt). */
export const POD_TOUCH = 44
