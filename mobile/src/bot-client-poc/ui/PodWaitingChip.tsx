// A small chip in the composer's dock, "↑ 要確認 2", while cards waiting on the owner are scrolled up
// out of sight. It has a row of its own above the input, on the canvas, so it never lies over a
// message. A tap takes the chat back to the nearest waiting card.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ArrowUpIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

/** The chip's row in the dock, for the chat's layout. */
export const POD_WAITING_CHIP_ROW = 36

export function PodWaitingChip({ count, onPress }: { count: number; onPress: () => void }) {
  const theme = usePodTheme()
  if (count <= 0) {
    return null
  }
  return (
    <View style={styles.row}>
      <Pressable
        testID="pod-jump-waiting"
        accessibilityRole="button"
        accessibilityLabel={`上にある要確認 ${count} 件へ移動`}
        hitSlop={8}
        onPress={onPress}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: pressed ? theme.surfaceHover : theme.surfaceSoft,
            borderColor: theme.floatingBorder
          }
        ]}
      >
        <ArrowUpIcon color={theme.ink2} size={12} />
        <View style={[styles.dot, { backgroundColor: theme.accent }]} />
        <Text style={[styles.text, { color: theme.ink }]}>要確認 {count}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { height: POD_WAITING_CHIP_ROW, flexDirection: 'row', alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: 12.5, fontWeight: '600' }
})
