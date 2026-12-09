// A short line at the bottom that fades on its own. Its timer is cleared when a newer toast replaces
// it and when the screen goes away, so it never sets state on an unmounted view.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { usePodTheme } from './pod-theme'

const TOAST_MS = 2200

export function usePodToast(): { toast: string | null; showToast: (message: string) => void } {
  const [toast, setToast] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(false)
  const showToast = useCallback((message: string) => {
    if (!mounted.current) {
      return
    }
    setToast(message)
    if (timer.current) {
      clearTimeout(timer.current)
    }
    timer.current = setTimeout(() => {
      timer.current = null
      setToast(null)
    }, TOAST_MS)
  }, [])
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [])
  return { toast, showToast }
}

export function PodToast({
  message,
  bottom,
  docked = false
}: {
  message: string | null
  bottom: number
  docked?: boolean
}) {
  const theme = usePodTheme()
  if (!message) {
    return docked ? <View style={{ height: bottom + 12 }} /> : null
  }
  return (
    <View
      pointerEvents="none"
      style={docked ? [styles.dock, { paddingBottom: bottom + 12 }] : [styles.wrap, { bottom }]}
    >
      <View style={[styles.toast, { backgroundColor: theme.pillButton }]}>
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.text, { color: theme.pillButtonText }]}
        >
          {message}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  dock: { alignItems: 'center', paddingTop: 4 },
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  toast: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, maxWidth: '86%' },
  text: { fontSize: 13.5, fontWeight: '500', textAlign: 'center' }
})
