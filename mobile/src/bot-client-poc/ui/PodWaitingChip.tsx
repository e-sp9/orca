// A small floating chip under the chat's header, "↑ 要確認 2", while cards waiting on the owner are
// scrolled up out of sight. A tap takes the chat back to the nearest one.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ArrowUpIcon } from './PodIcons'
import { podFloatShadow, usePodTheme } from './pod-theme'

export function PodWaitingChip({
  count,
  top,
  onPress
}: {
  count: number
  top: number
  onPress: () => void
}) {
  const theme = usePodTheme()
  if (count <= 0) {
    return null
  }
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top }]}>
      <Pressable
        testID="pod-jump-waiting"
        accessibilityRole="button"
        accessibilityLabel={`上にある要確認 ${count} 件へ移動`}
        hitSlop={8}
        onPress={onPress}
        style={({ pressed }) => [
          styles.chip,
          podFloatShadow(theme),
          pressed && { backgroundColor: theme.surfaceSoft }
        ]}
      >
        <ArrowUpIcon color={theme.ink2} size={13} />
        <View style={[styles.dot, { backgroundColor: theme.accent }]} />
        <Text style={[styles.text, { color: theme.ink }]}>要確認 {count}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingLeft: 11,
    paddingRight: 13,
    borderRadius: 16
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: 12.5, fontWeight: '600' }
})
