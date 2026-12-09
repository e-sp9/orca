import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { podWebElement, usePodOverlayFocus, type PodFocusTarget } from './PodOverlay'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

export type PodPopoverItem = {
  key: string
  label: string
  icon: (color: string) => ReactNode
  onPress: () => void
  disabled?: boolean
}

export function PodPopover({
  top,
  insets,
  origin,
  items,
  onClose,
  testID
}: {
  top: number
  insets: { top: number; right: number; bottom: number; left: number }
  origin: PodFocusTarget
  items: readonly PodPopoverItem[]
  onClose: () => void
  testID: string
}) {
  const theme = usePodTheme()
  const [pane, setPane] = useState({ width: 0, height: 0 })
  const menu = useRef<ComponentRef<typeof View>>(null)
  const first = useRef<ComponentRef<typeof View>>(null)
  const ready = pane.width > 0 && pane.height > 0
  const firstKey = items.find((item) => !item.disabled)?.key
  usePodDismiss(onClose, POD_LAYER.popover)
  usePodOverlayFocus(() => first.current, origin, ready)

  useEffect(() => {
    if (Platform.OS !== 'web' || !ready) {
      return
    }
    const element = podWebElement(menu.current)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
        return
      }
      const rows = Array.from(
        element?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ??
          []
      )
      if (rows.length === 0) {
        return
      }
      event.preventDefault()
      const active = podWebElement(document.activeElement)
      const current = active ? rows.indexOf(active) : -1
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = current === -1 ? (step === 1 ? 0 : rows.length - 1) : current + step
      rows[(next + rows.length) % rows.length]?.focus()
    }
    element?.addEventListener('keydown', onKey)
    return () => element?.removeEventListener('keydown', onKey)
  }, [ready])

  const gutter = 12
  const right = insets.right + gutter
  const safeTop = insets.top + gutter
  const bottom = pane.height - insets.bottom - gutter
  const menuTop = bottom - top >= POD_MIN_TAP_TARGET + 14 ? top : safeTop
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.layer]}
      testID={testID}
      onLayout={({ nativeEvent: { layout } }) =>
        setPane((current) =>
          current.width === layout.width && current.height === layout.height
            ? current
            : { width: layout.width, height: layout.height }
        )
      }
    >
      <Pressable
        testID={`${testID}-outside`}
        tabIndex={-1}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      {ready ? (
        <View
          ref={menu}
          accessibilityRole="menu"
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              top: menuTop,
              right,
              width: Math.max(0, Math.min(244, pane.width - right - insets.left - gutter)),
              maxHeight: Math.max(0, bottom - menuTop),
              backgroundColor: theme.popover,
              borderColor: theme.popoverBorder,
              boxShadow:
                theme.mode === 'dark'
                  ? '0px 10px 30px rgba(0,0,0,0.45)'
                  : '0px 12px 34px rgba(0,0,0,0.13), 0px 2px 6px rgba(0,0,0,0.05)'
            }
          ]}
        >
          <ScrollView
            testID={`${testID}-scroll`}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.rows}
          >
            {items.map((item) => (
              <Pressable
                key={item.key}
                ref={item.key === firstKey ? first : undefined}
                testID={`${testID}-${item.key}`}
                accessibilityRole="menuitem"
                accessibilityLabel={item.label}
                disabled={item.disabled}
                aria-disabled={item.disabled}
                onPress={() => {
                  onClose()
                  item.onPress()
                }}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { backgroundColor: theme.surfaceHover }
                ]}
              >
                <View style={styles.icon}>{item.icon(theme.ink2)}</View>
                <Text style={[styles.label, { color: item.disabled ? theme.ink3 : theme.ink }]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  layer: { zIndex: 30 },
  card: { position: 'absolute', borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  rows: { paddingVertical: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: POD_MIN_TAP_TARGET,
    paddingLeft: 18,
    paddingRight: 22,
    paddingVertical: 8
  },
  icon: { width: 22, alignItems: 'center', flexShrink: 0 },
  label: { flexShrink: 1, fontSize: 16, letterSpacing: 0.1 }
})
