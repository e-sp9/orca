// PodChat's palette: a white canvas with monochrome ink (Light, the default) and its charcoal Dark
// twin. Colour is left to the bots' glyphs, the tone each bot lends its own chat (`tint`) and the
// orange Needs you mark. Kept apart from the official app's theme so PodChat's look never shifts
// with upstream restyles.
import { createContext, useContext } from 'react'
import { POD_BOT_THEME_TEXT, podBotThemeColor } from '../core/pod-bot-theme'

export type PodThemeMode = 'light' | 'dark'

export type PodTheme = {
  mode: PodThemeMode
  /** The chat canvas, and the talk list on a phone. */
  bg: string
  /** The talk list beside a chat (two panes). */
  sidebar: string
  /** Sheets. */
  surface: string
  /** Inputs and quiet fills. */
  surfaceSoft: string
  /** A bot's words: a borderless fill. */
  botBubble: string
  /** What the bot asks through or hands over (choices, approvals, files): a fill one step off the
   *  canvas inside a thin line, so a card never reads as a bubble. */
  card: string
  cardBorder: string
  /** A card that is settled (answered, approved, sent back): a calm fill with no line, folded to
   *  a heading and a line or two. */
  summaryCard: string
  /** The small A / B / C key of a choice. */
  choiceKey: string
  /** Pressed and selected rows. */
  surfaceHover: string
  /** The floating circles, the bot pill and the composer: always opaque, so their shadow never
   *  shows through. */
  floating: string
  floatingBorder: string
  userBubble: string
  userText: string
  /** The send arrow's fill; inside a chat, the open bot's theme colour. */
  tint: string
  onTint: string
  /** A pinned bot's star. */
  star: string
  onStar: string
  ink: string
  ink2: string
  ink3: string
  border: string
  borderStrong: string
  /** Needs you: the one colour the chrome itself uses. */
  accent: string
  statusAccent: string
  accentSoft: string
  onAccent: string
  /** A step that can't be undone (delete a chat): its words, and the fill of its confirm button
   *  with `onDanger` on it. */
  danger: string
  onDanger: string
  online: string
  /** A count on the `online` green (workers at work). */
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
  /** Markdown inside a bot bubble: code blocks and tables sit on their own surface. */
  codeBg: string
  /** Inline `code`, item / file chips. */
  inlineCodeBg: string
  chipBg: string
  /** A quote's left bar and a rule's line. */
  quoteBar: string
  rule: string
  /** A list's bullet: decoration, so quieter than the words beside it. */
  bullet: string
  tableHeadBg: string
  /** The faint line around a code block or a table, and between a table's rows. */
  tableLine: string
  /** The menu that drops from a … button: a step above the canvas inside a thin line. */
  popover: string
  popoverBorder: string
  /** A profile's grouped rows: one rounded card per group, a thin line between its rows. */
  group: string
  groupBorder: string
  groupLine: string
  /** A switch that is off, and its knob (on, the track takes the bot's theme colour). */
  switchOff: string
  switchKnob: string
  /** The row a search inside the chat stopped on: a soft amber band behind it. */
  searchHit: string
}

export const POD_LIGHT: PodTheme = {
  mode: 'light',
  bg: '#FFFFFF',
  sidebar: '#F7F7F7',
  surface: '#FFFFFF',
  surfaceSoft: '#F2F2F2',
  botBubble: '#F2F2F2',
  card: '#FFFFFF',
  cardBorder: '#E4E4E4',
  summaryCard: '#F4F4F5',
  choiceKey: '#F4F4F5',
  surfaceHover: '#EAEAEA',
  floating: '#FFFFFF',
  floatingBorder: 'rgba(0,0,0,0.045)',
  userBubble: '#141414',
  userText: '#FFFFFF',
  tint: '#141414',
  onTint: '#FFFFFF',
  star: '#F5A623',
  onStar: '#141414',
  ink: '#0E0E0E',
  ink2: '#5C5C5C',
  ink3: '#686868',
  border: '#EDEDED',
  borderStrong: '#E2E2E2',
  accent: '#E8650F',
  statusAccent: '#A23E00',
  accentSoft: '#FDEFE5',
  onAccent: '#FFFFFF',
  danger: '#C62828',
  onDanger: '#FFFFFF',
  online: '#16A34A',
  onOnline: '#03140A',
  badgeBg: '#F2F2F2',
  badgeText: '#3C3C3C',
  pillButton: '#0E0E0E',
  pillButtonText: '#FFFFFF',
  pillSecondary: '#EFEFEF',
  pillSecondaryText: '#0E0E0E',
  backdrop: 'rgba(0,0,0,0.32)',
  answeredBg: '#E9E9EB',
  answeredText: '#5C5C5C',
  codeBg: '#FAFAF9',
  inlineCodeBg: 'rgba(0,0,0,0.055)',
  chipBg: '#E5E5E3',
  quoteBar: '#CFCFCC',
  rule: '#DCDCDA',
  bullet: '#9A9A9A',
  tableHeadBg: 'rgba(0,0,0,0.035)',
  tableLine: 'rgba(0,0,0,0.08)',
  popover: '#FFFFFF',
  popoverBorder: 'rgba(0,0,0,0.06)',
  group: '#FFFFFF',
  groupBorder: '#E4E4E4',
  groupLine: '#EDEDED',
  switchOff: '#85858A',
  switchKnob: '#FFFFFF',
  searchHit: 'rgba(245,166,35,0.20)'
}

// Dark keeps Light's restraint on a calm charcoal rather than pure black: bot bubbles one step up
// with no line, cards a half step up inside a thin bright line, floating chrome a step above both,
// and secondary text that still reads (ink3 is about 6.2:1 on the canvas and 4.8:1 on a selected
// row, the brightest surface it sits on).
export const POD_DARK: PodTheme = {
  mode: 'dark',
  bg: '#141414',
  sidebar: '#0F0F10',
  surface: '#1C1C1E',
  surfaceSoft: '#262629',
  botBubble: '#1E1E20',
  card: '#19191B',
  cardBorder: 'rgba(255,255,255,0.10)',
  summaryCard: '#1A1A1C',
  choiceKey: '#242426',
  surfaceHover: '#2A2A2E',
  floating: '#202022',
  floatingBorder: 'rgba(255,255,255,0.12)',
  // Until a chat lends its bot's colour, your own bubble is the neutral theme tone.
  userBubble: '#4A4A52',
  userText: '#FFFFFF',
  tint: '#F2F2F2',
  onTint: '#141414',
  star: '#F5A623',
  onStar: '#141414',
  ink: '#F4F4F4',
  ink2: '#BDBDBD',
  ink3: '#969696',
  border: '#2A2A2E',
  borderStrong: '#3A3A3F',
  accent: '#FF8A3D',
  statusAccent: '#FF8A3D',
  accentSoft: '#3B2414',
  onAccent: '#140A03',
  danger: '#FF6B61',
  onDanger: '#1A0503',
  online: '#22C55E',
  onOnline: '#03140A',
  badgeBg: '#2E2E33',
  badgeText: '#E4E4E4',
  pillButton: '#F2F2F2',
  pillButtonText: '#141414',
  pillSecondary: '#2E2E33',
  pillSecondaryText: '#F2F2F2',
  backdrop: 'rgba(0,0,0,0.62)',
  answeredBg: '#2A2A2E',
  answeredText: '#C9C9C9',
  codeBg: '#161618',
  inlineCodeBg: 'rgba(255,255,255,0.08)',
  chipBg: '#34343A',
  quoteBar: '#55555C',
  rule: '#3C3C42',
  bullet: '#77777C',
  tableHeadBg: 'rgba(255,255,255,0.045)',
  tableLine: 'rgba(255,255,255,0.09)',
  popover: '#242426',
  popoverBorder: 'rgba(255,255,255,0.10)',
  group: '#1E1E20',
  groupBorder: 'rgba(255,255,255,0.09)',
  groupLine: 'rgba(255,255,255,0.07)',
  switchOff: '#3A3A3F',
  switchKnob: '#FFFFFF',
  searchHit: 'rgba(245,166,35,0.18)'
}

export function podTheme(mode: PodThemeMode): PodTheme {
  return mode === 'dark' ? POD_DARK : POD_LIGHT
}

export const PodThemeContext = createContext<PodTheme>(POD_LIGHT)

export function usePodTheme(): PodTheme {
  return useContext(PodThemeContext)
}

/**
 * The open chat's palette: the send arrow takes the bot's theme colour in both modes, and in Dark
 * your own bubble takes it too (Light keeps its ink bubble).
 */
export function podChatTheme(theme: PodTheme, glyphColor: string | null): PodTheme {
  const tone = podBotThemeColor(glyphColor)
  return {
    ...theme,
    tint: tone,
    onTint: POD_BOT_THEME_TEXT,
    ...(theme.mode === 'dark' ? { userBubble: tone, userText: POD_BOT_THEME_TEXT } : {})
  }
}

/**
 * The floating circle / pill look. Light floats on a wide, soft drop shadow under a barely-there
 * line; Dark, where a shadow can't show, carries its edge on a thin bright line. The fill is always
 * opaque, so Android's shadow never shows through.
 */
export function podFloatShadow(theme: PodTheme) {
  return {
    backgroundColor: theme.floating,
    borderWidth: 1,
    borderColor: theme.floatingBorder,
    boxShadow:
      theme.mode === 'dark'
        ? '0px 4px 14px rgba(0,0,0,0.28)'
        : '0px 6px 22px rgba(0,0,0,0.10), 0px 1px 3px rgba(0,0,0,0.05)'
  }
}

/** Two panes from this width up: a Fold's inner screen, a tablet, a landscape phone. */
export const POD_TWO_PANE_MIN_WIDTH = 700
export const POD_LIST_PANE_WIDTH = 300
/** The chat's column never runs wider than this, so lines stay readable on a tablet. */
export const POD_CHAT_MAX_WIDTH = 720
/** The smallest comfortable touch target (Material 48dp, Apple 44pt). */
export const POD_TOUCH = 44
export const POD_MIN_TAP_TARGET = 48
