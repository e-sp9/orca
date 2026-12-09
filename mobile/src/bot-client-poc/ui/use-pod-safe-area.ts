import { useContext } from 'react'
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context'

export function usePodSafeArea(): EdgeInsets | null {
  return useContext(SafeAreaInsetsContext)
}
