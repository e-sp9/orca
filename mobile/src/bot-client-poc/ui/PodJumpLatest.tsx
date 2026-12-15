// The small round button that brings a chat scrolled well up back to its newest row. It floats just
// above the dock (the waiting chip, the workers' line and the composer), so it never covers them.
import { chatJa } from '../locales/pod-chat-ja'
import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronDownIcon } from './PodIcons'
import { podOutline, usePodTheme } from './pod-theme'

export function PodJumpLatest({ bottom, onPress }: { bottom: number; onPress: () => void }) {
  const theme = usePodTheme()
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <Pressable
        testID="pod-jump-latest"
        accessibilityRole="button"
        accessibilityLabel={chatJa.latest}
        hitSlop={8}
        onPress={onPress}
        style={[styles.button, podOutline(theme)]}
      >
        <ChevronDownIcon color={theme.ink} size={16} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  button: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  }
})
