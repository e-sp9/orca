import { useEffect } from 'react'
import { AppState, NativeModules, Platform } from 'react-native'
import type { PodHealthSync } from '../core/pod-health-model'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

export function usePodHealthConnect(): PodHealthSync | undefined {
  const bridge: PodHealthSync | undefined =
    POD_CHAT_ENTRY_ENABLED && Platform.OS === 'android'
      ? NativeModules.SaboHealthConnect
      : undefined
  useEffect(() => {
    if (!bridge) {
      return
    }
    const sync = () => {
      void bridge.syncIfDue().catch(() => undefined)
    }
    if (AppState.currentState === 'active') {
      sync()
    }
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        sync()
      }
    })
    return () => listener.remove()
  }, [bridge])
  return bridge
}
