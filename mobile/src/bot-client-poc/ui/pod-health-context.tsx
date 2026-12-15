import { createContext, useContext } from 'react'
import type { PodHealthStatus, PodHealthSync } from '../core/pod-health-model'

export type HealthContextValue = {
  bridge: PodHealthSync
  subscribe?: (receive: (status: PodHealthStatus) => void) => () => void
}

const HealthContext = createContext<HealthContextValue | undefined>(undefined)
export const PodHealthProvider = HealthContext.Provider
export function usePodHealth() {
  return useContext(HealthContext)
}
