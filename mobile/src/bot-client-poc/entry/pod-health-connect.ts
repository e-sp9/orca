import { useEffect, useMemo } from 'react'
import { AppState, NativeModules, Platform } from 'react-native'
import type { HealthContextValue } from '../ui/pod-health-context'
import type { PodHealthStatus, PodHealthSync } from '../core/pod-health-model'
import { POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'

export function usePodHealthConnect(): HealthContextValue | undefined {
  const bridge: PodHealthSync | undefined =
    POD_CHAT_ENTRY_ENABLED && Platform.OS === 'android'
      ? NativeModules.SaboHealthConnect
      : undefined
  const listeners = useMemo(() => new Set<(status: PodHealthStatus) => void>(), [])
  useEffect(() => {
    if (!bridge) {
      return
    }
    let active = true
    const sync = () => {
      void bridge
        .syncIfDue()
        .then((status) => {
          if (active) {
            for (const receive of listeners) {
              receive(status)
            }
          }
        })
        .catch(() => undefined)
    }
    if (AppState.currentState === 'active') {
      sync()
    }
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        sync()
      }
    })
    return () => {
      active = false
      listener.remove()
    }
  }, [bridge, listeners])
  return useMemo(
    () =>
      bridge && {
        bridge,
        subscribe(receive) {
          listeners.add(receive)
          return () => {
            listeners.delete(receive)
          }
        }
      },
    [bridge, listeners]
  )
}
