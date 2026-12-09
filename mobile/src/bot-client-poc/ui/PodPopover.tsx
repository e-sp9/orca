// The menu that drops from a … button: a rounded card right under the button, each row an icon and
// a label. A tap outside, Android's back or Esc closes it. Drawn inside the pane that owns the
// button (no native Modal), so beside the list on an unfolded Fold it stays in the chat's pane.
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

export type PodPopoverItem = {
  key: string
  label: string
  icon: (color: string) => ReactNode
  onPress: () => void
}

export function PodPopover({
  top,
  right,
  items,
  onClose,
  testID
}: {
  /** Where the card's top right corner sits in its pane: just under the … button. */
  top: number
  right: number
  items: readonly PodPopoverItem[]
  onClose: () => void
  testID: string
}) {
  const theme = usePodTheme()
  usePodDismiss(onClose, POD_LAYER.popover)
  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} testID={testID}>
      <Pressable
        testID={`${testID}-outside`}
        accessibilityRole="button"
        accessibilityLabel="メニューを閉じる"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <View
        accessibilityRole="menu"
        style={[
          styles.card,
          {
            top,
            right,
            backgroundColor: theme.popover,
            borderColor: theme.popoverBorder,
            boxShadow:
              theme.mode === 'dark'
                ? '0px 10px 30px rgba(0,0,0,0.45)'
                : '0px 12px 34px rgba(0,0,0,0.13), 0px 2px 6px rgba(0,0,0,0.05)'
          }
        ]}
      >
        {items.map((item) => (
          <Pressable
            key={item.key}
            testID={`${testID}-${item.key}`}
            accessibilityRole="menuitem"
            accessibilityLabel={item.label}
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
            <Text numberOfLines={1} style={[styles.label, { color: theme.ink }]}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  layer: { zIndex: 30 },
  card: {
    position: 'absolute',
    minWidth: 224,
    maxWidth: 320,
    borderRadius: 20,
    borderWidth: 1,
    paddingVertical: 6,
    overflow: 'hidden'
  },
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
