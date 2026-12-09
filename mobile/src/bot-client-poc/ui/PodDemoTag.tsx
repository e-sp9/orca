// A small "DEMO" tag that stays on screen (the list's top, the chat's header) while PodChat runs
// on the in-memory host, so mock chats are never taken for a paired desktop's.
import { StyleSheet, Text, View } from 'react-native'
import { podFloatShadow, usePodTheme } from './pod-theme'

export function PodDemoTag({ floating }: { floating?: boolean }) {
  const theme = usePodTheme()
  return (
    <View
      testID="pod-demo-tag"
      accessible
      accessibilityLabel="デモ表示中（モックデータ）"
      style={[
        styles.tag,
        floating
          ? [styles.floating, podFloatShadow(theme)]
          : { backgroundColor: theme.badgeBg, borderColor: theme.borderStrong }
      ]}
    >
      <Text allowFontScaling={false} style={[styles.text, { color: theme.ink2 }]}>
        DEMO
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  tag: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth * 2,
    flexShrink: 0
  },
  floating: { height: 26, borderRadius: 13, paddingHorizontal: 9 },
  text: { fontSize: 10, fontWeight: '700', letterSpacing: 0.9 }
})
