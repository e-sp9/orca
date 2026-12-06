// The phone's status bar icons follow PodChat's own theme (light icons on the Dark canvas), even
// when the menu picks a theme the system isn't using.
import { StatusBar } from 'expo-status-bar'
import type { PodThemeMode } from './pod-theme'

export function PodStatusBar({ mode }: { mode: PodThemeMode }) {
  return <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
}
