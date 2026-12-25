import type { Ref } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { chatJa } from '../locales/pod-chat-ja'
import { needsJa } from '../locales/pod-needs-ja'
import { ChevronRightIcon } from './PodMenuIcons'
import type { PodView } from './PodOverlay'
import { Diamond } from './PodVector'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

export function PodNeedsRow(props: {
  label: string
  count: number
  preview: string
  action: string
  direction: 'up' | 'right'
  onPress: () => void
  testID: string
  buttonRef?: Ref<PodView>
}) {
  const { label, count, preview, action, direction } = props
  const theme = usePodTheme()
  return (
    <Pressable
      ref={props.buttonRef}
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      accessibilityLabel={needsJa.announce(label, count, preview, action)}
      aria-expanded={direction === 'up' ? false : undefined}
      accessibilityState={direction === 'up' ? { expanded: false } : undefined}
      onPress={props.onPress}
      testID={props.testID}
      style={styles.row}
    >
      <Diamond color={theme.accent} />
      <Text style={[styles.label, { color: theme.accent }]}>
        {label} {count}
      </Text>
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 13, color: theme.ink2 }}>
        {preview}
      </Text>
      <Text style={[styles.label, { color: theme.accent }]}>{action}</Text>
      <View style={direction === 'up' ? styles.up : undefined}>
        <ChevronRightIcon color={theme.accent} size={15} />
      </View>
    </Pressable>
  )
}

export function PodNeedsHeader({
  index,
  count,
  onPick,
  onFold,
  foldButtonRef
}: {
  index: number
  count: number
  onPick: (index: number) => void
  onFold?: () => void
  foldButtonRef?: Ref<PodView>
}) {
  const theme = usePodTheme()
  const arrow = (by: -1 | 1) => {
    const name = by === -1 ? 'previous' : 'next'
    return (
      <Pressable
        testID={onFold ? `pod-${name}-prompt` : `pod-elsewhere-${name}`}
        accessibilityRole="button"
        accessibilityLabel={by === -1 ? chatJa.previousQuestion : chatJa.nextQuestion}
        onPress={() => onPick((index + by + count) % count)}
        style={styles.target}
      >
        <View style={by === -1 ? styles.previous : undefined}>
          <ChevronRightIcon color={theme.accent} size={18} />
        </View>
      </Pressable>
    )
  }
  return (
    <View style={[styles.row, { gap: 0 }]}>
      <Diamond color={theme.accent} />
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={[styles.label, { marginLeft: 6, flex: 1, color: theme.accent }]}
      >
        {chatJa.needsYou}
      </Text>
      {count > 1 ? (
        <>
          {arrow(-1)}
          <Text accessibilityLiveRegion="polite" style={{ color: theme.accent, fontSize: 13 }}>
            {index + 1} / {count}
          </Text>
          {arrow(1)}
        </>
      ) : null}
      {onFold ? (
        <Pressable
          ref={foldButtonRef}
          testID="pod-waiting-toggle"
          accessibilityRole="button"
          accessibilityLabel={`${chatJa.needsYou} を${needsJa.fold}`}
          aria-expanded={true}
          accessibilityState={{ expanded: true }}
          onPress={onFold}
          style={styles.target}
        >
          <Text style={[styles.label, { color: theme.accent }]}>{needsJa.fold}</Text>
          <View style={styles.down}>
            <ChevronRightIcon color={theme.accent} size={15} />
          </View>
        </Pressable>
      ) : null}
    </View>
  )
}

const targetSize = Math.max(48, POD_MIN_TAP_TARGET)
const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: targetSize
  },
  label: { fontSize: 13, fontWeight: '700' },
  target: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: targetSize,
    minHeight: targetSize
  },
  previous: { transform: [{ rotate: '180deg' }] },
  up: { transform: [{ rotate: '-90deg' }] },
  down: { transform: [{ rotate: '90deg' }] }
})
