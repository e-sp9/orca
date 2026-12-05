// A bottom sheet drawn inside the app's own root view (no native Modal), so it behaves the same on
// a phone, an unfolded Fold and the web preview.
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { CloseIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

export function PodSheet({
  title,
  onClose,
  children,
  full,
  testID
}: {
  title: string
  onClose: () => void
  children: ReactNode
  /** A near full-screen card, for the HTML document viewer. */
  full?: boolean
  testID?: string
}) {
  const theme = usePodTheme()
  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} testID={testID}>
      <Pressable
        accessibilityLabel="閉じる"
        onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.backdrop }]}
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.surface },
          full ? styles.full : styles.bottom
        ]}
      >
        {full ? null : <View style={[styles.grab, { backgroundColor: theme.borderStrong }]} />}
        <View style={styles.titleRow}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="閉じる"
            onPress={onClose}
            style={[styles.close, { backgroundColor: theme.surfaceSoft }]}
          >
            <CloseIcon color={theme.ink2} />
          </Pressable>
        </View>
        <View style={full ? styles.fullBody : null}>{children}</View>
      </View>
    </View>
  )
}

export function PodSheetRow({
  label,
  detail,
  trailing,
  onPress,
  testID
}: {
  label: string
  detail?: string | null
  trailing?: string | null
  onPress?: () => void
  testID?: string
}) {
  const theme = usePodTheme()
  return (
    <Pressable
      testID={testID}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.surfaceSoft }]}
    >
      <View style={styles.rowBody}>
        <Text numberOfLines={1} style={[styles.rowLabel, { color: theme.ink }]}>
          {label}
        </Text>
        {detail ? (
          <Text numberOfLines={1} style={[styles.rowDetail, { color: theme.ink3 }]}>
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <Text style={[styles.rowTrailing, { color: theme.ink3 }]}>{trailing}</Text>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  layer: { zIndex: 40, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22
  },
  bottom: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '82%' },
  full: {
    width: '96%',
    maxWidth: 900,
    height: '88%',
    borderRadius: 22,
    marginBottom: 14,
    paddingTop: 14
  },
  fullBody: { flex: 1, borderRadius: 14, overflow: 'hidden' },
  grab: { width: 36, height: 4, borderRadius: 999, alignSelf: 'center', marginBottom: 12 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  title: { fontSize: 15, fontWeight: '700', flex: 1, marginRight: 8 },
  close: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderRadius: 12
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 13.5 },
  rowDetail: { fontSize: 11.5, marginTop: 1 },
  rowTrailing: { fontSize: 11.5 }
})
