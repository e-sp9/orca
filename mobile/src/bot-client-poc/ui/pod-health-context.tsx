import { createContext, useContext } from 'react'
import type { PodHealthSync } from '../core/pod-health-model'

const HealthContext = createContext<PodHealthSync | undefined>(undefined)
export const PodHealthProvider = HealthContext.Provider
export function usePodHealth() {
  return useContext(HealthContext)
}
