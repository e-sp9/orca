// A short line at the bottom that fades on its own. Its timer is cleared when a newer toast replaces
// it and when the screen goes away, so it never sets state on an unmounted view. A toast can carry
// one action (元に戻す after hiding chats): it stays a little longer, and the action closes it.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

const TOAST_MS = 2200
const ACTION_TOAST_MS = 6000

export type PodToastAction = { label: string; onPress: () => void }
export type PodShowToast = (message: string, action?: PodToastAction) => void

export function usePodToast(): {
  toast: string | null
  toastAction: PodToastAction | null
  showToast: PodShowToast
} {
  const [shown, setShown] = useState<{ message: string; action: PodToastAction | null } | null>(
    null
  )
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(false)
  const hide = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    setShown(null)
  }, [])
  const showToast = useCallback<PodShowToast>(
    (message, action) => {
      if (!mounted.current) {
        return
      }
      setShown({
        message,
        action: action
          ? {
              label: action.label,
              onPress: () => {
                hide()
                action.onPress()
              }
            }
          : null
      })
      if (timer.current) {
        clearTimeout(timer.current)
      }
      timer.current = setTimeout(
        () => {
          timer.current = null
          setShown(null)
        },
        action ? ACTION_TOAST_MS : TOAST_MS
      )
    },
    [hide]
  )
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
  return { toast: shown?.message ?? null, toastAction: shown?.action ?? null, showToast }
}

export function PodToast({
  message,
  action = null,
  bottom,
  docked = false
}: {
  message: string | null
  action?: PodToastAction | null
  bottom: number
  docked?: boolean
}) {
  const theme = usePodTheme()
  if (!message) {
    return docked ? <View style={{ height: bottom + 12 }} /> : null
  }
  return (
    <View
      pointerEvents={action ? 'box-none' : 'none'}
      style={docked ? [styles.dock, { paddingBottom: bottom + 12 }] : [styles.wrap, { bottom }]}
    >
      <View
        style={[styles.toast, action && styles.withAction, { backgroundColor: theme.pillButton }]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.text, action && styles.textWithAction, { color: theme.pillButtonText }]}
        >
          {message}
        </Text>
        {action ? (
          <Pressable
            testID="pod-toast-action"
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={action.onPress}
            style={styles.action}
          >
            <Text style={[styles.actionText, { color: theme.pillButtonText }]}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  dock: { alignItems: 'center', paddingTop: 4 },
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  toast: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, maxWidth: '86%' },
  withAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 0,
    paddingRight: 4,
    borderRadius: 24
  },
  text: { fontSize: 13.5, fontWeight: '500', textAlign: 'center' },
  textWithAction: { flexShrink: 1, textAlign: 'left', paddingVertical: 11 },
  action: {
    minHeight: POD_MIN_TAP_TARGET,
    minWidth: POD_MIN_TAP_TARGET,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  actionText: { fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' }
})
