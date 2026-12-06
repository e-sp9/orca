// A bottom sheet drawn inside the app's own root view (no native Modal), so it behaves the same on
// a phone, an unfolded Fold and the web preview. Its title stays put and its rows scroll when there
// are more than the sheet's height holds; an optional footer stays under them.
import type { ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { CloseIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

export function PodSheet({
  title,
  onClose,
  children,
  full,
  footer,
  bottomInset = 0,
  testID
}: {
  title: string
  onClose: () => void
  children: ReactNode
  /** Rows kept under the scrolling ones (a sheet's own action). */
  footer?: ReactNode
  /** A near full-screen card, for the HTML document viewer. */
  full?: boolean
  /** The home indicator / gesture bar: the sheet's last row stays above it. */
  bottomInset?: number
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
          { backgroundColor: theme.surface, borderColor: theme.border },
          full ? [styles.full, { marginBottom: 14 + bottomInset }] : styles.bottom,
          full ? null : { paddingBottom: 18 + bottomInset }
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
            hitSlop={8}
            onPress={onClose}
            style={[styles.close, { backgroundColor: theme.surfaceSoft }]}
          >
            <CloseIcon color={theme.ink2} />
          </Pressable>
        </View>
        {full ? (
          <View style={styles.fullBody}>{children}</View>
        ) : (
          <ScrollView
            style={styles.scroll}
            testID={testID ? `${testID}-scroll` : undefined}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        )}
        {footer && !full ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    </View>
  )
}

export function PodSheetRow({
  label,
  detail,
  trailing,
  trailingAccent,
  current,
  onPress,
  testID
}: {
  label: string
  detail?: string | null
  trailing?: string | null
  /** The trailing word is a Needs you mark. */
  trailingAccent?: boolean
  /** The row is what's open now. */
  current?: boolean
  onPress?: () => void
  testID?: string
}) {
  const theme = usePodTheme()
  return (
    <Pressable
      testID={testID}
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={current ? { selected: true } : undefined}
      style={({ pressed }) => [
        styles.row,
        (pressed || current) && { backgroundColor: theme.surfaceSoft }
      ]}
    >
      <View style={styles.rowBody}>
        <Text
          numberOfLines={1}
          style={[styles.rowLabel, { color: theme.ink }, current && styles.rowLabelCurrent]}
        >
          {label}
        </Text>
        {detail ? (
          <Text numberOfLines={1} style={[styles.rowDetail, { color: theme.ink3 }]}>
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <Text
          numberOfLines={1}
          style={[
            styles.rowTrailing,
            { color: trailingAccent ? theme.accent : theme.ink3 },
            trailingAccent && styles.rowTrailingAccent
          ]}
        >
          {trailing}
        </Text>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  layer: { zIndex: 40, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 18,
    borderWidth: StyleSheet.hairlineWidth * 2
  },
  bottom: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderBottomWidth: 0,
    maxHeight: '82%'
  },
  full: {
    width: '96%',
    maxWidth: 900,
    height: '88%',
    borderRadius: 24,
    paddingTop: 12,
    paddingBottom: 12
  },
  fullBody: { flex: 1, borderRadius: 14, overflow: 'hidden' },
  // Shrinks to what's left of the sheet's 82% under the title, then scrolls.
  scroll: { flexGrow: 0, flexShrink: 1 },
  footer: { flexShrink: 0, paddingTop: 4 },
  grab: { width: 36, height: 4, borderRadius: 999, alignSelf: 'center', marginBottom: 12 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  title: { fontSize: 16, fontWeight: '600', flex: 1, marginRight: 8, paddingLeft: 4 },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 15 },
  rowLabelCurrent: { fontWeight: '600' },
  rowDetail: { fontSize: 12.5, marginTop: 2 },
  rowTrailing: { fontSize: 12.5, flexShrink: 0, maxWidth: '45%' },
  rowTrailingAccent: { fontWeight: '600' }
})
