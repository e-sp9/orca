// PodChat's palette: a white canvas with monochrome ink (Light, the default) and its Dark twin.
// Kept apart from the official app's theme so PodChat's look never shifts with upstream restyles.
import { createContext, useContext } from 'react'

export type PodThemeMode = 'light' | 'dark'

export type PodTheme = {
  mode: PodThemeMode
  bg: string
  sidebar: string
  surface: string
  surfaceSoft: string
  surfaceHover: string
  userBubble: string
  userText: string
  ink: string
  ink2: string
  ink3: string
  border: string
  borderStrong: string
  accent: string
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
  glass: string
  shadow: string
}

export const POD_LIGHT: PodTheme = {
  mode: 'light',
  bg: '#FFFFFF',
  sidebar: '#F7F7F6',
  surface: '#FFFFFF',
  surfaceSoft: '#F2F2F0',
  surfaceHover: '#EAEAE7',
  userBubble: '#0E0E0E',
  userText: '#FFFFFF',
  ink: '#111111',
  ink2: '#5C5C58',
  ink3: '#969691',
  border: '#EBEBEA',
  borderStrong: '#DEDEDB',
  accent: '#E86F1C',
  online: '#16A34A',
  badgeBg: '#F0F0ED',
  badgeText: '#444440',
  pillButton: '#141414',
  pillButtonText: '#FFFFFF',
  pillSecondary: '#EFEFEC',
  pillSecondaryText: '#141414',
  backdrop: 'rgba(17,17,17,0.28)',
  answeredBg: '#EEF7F1',
  answeredText: '#166534',
  glass: 'rgba(255,255,255,0.94)',
  shadow: '#000000'
}

export const POD_DARK: PodTheme = {
  mode: 'dark',
  bg: '#0C0C0C',
  sidebar: '#121212',
  surface: '#181818',
  surfaceSoft: '#1F1F1E',
  surfaceHover: '#292927',
  userBubble: '#F4F4F2',
  userText: '#0E0E0E',
  ink: '#F5F5F3',
  ink2: '#A8A8A2',
  ink3: '#6F6F6A',
  border: '#252523',
  borderStrong: '#30302D',
  accent: '#F08A3E',
  online: '#22C55E',
  badgeBg: '#262624',
  badgeText: '#D4D4CF',
  pillButton: '#F4F4F2',
  pillButtonText: '#0E0E0E',
  pillSecondary: '#262624',
  pillSecondaryText: '#F4F4F2',
  backdrop: 'rgba(0,0,0,0.55)',
  answeredBg: '#12301F',
  answeredText: '#86EFAC',
  glass: 'rgba(28,28,27,0.94)',
  shadow: '#000000'
}

export function podTheme(mode: PodThemeMode): PodTheme {
  return mode === 'dark' ? POD_DARK : POD_LIGHT
}

export const PodThemeContext = createContext<PodTheme>(POD_LIGHT)

export function usePodTheme(): PodTheme {
  return useContext(PodThemeContext)
}

/** The floating white-circle / white-pill look: a soft drop shadow plus a hairline ring. */
export function podFloatShadow(theme: PodTheme) {
  return {
    shadowColor: theme.shadow,
    shadowOpacity: theme.mode === 'dark' ? 0.4 : 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
    borderWidth: 1,
    borderColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.055)'
  }
}

/** Two panes from this width up: a Fold's inner screen, a tablet, a landscape phone. */
export const POD_TWO_PANE_MIN_WIDTH = 700
export const POD_LIST_PANE_WIDTH = 300
