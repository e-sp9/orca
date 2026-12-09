// A sheet drawn inside the app's own root view (no native Modal), so it behaves the same on a
// phone, an unfolded Fold and the web preview. On a phone it rises from the bottom under large
// round corners; from two panes up it is a card in the middle of the screen, so it never hangs off
// the seam between the list and the chat. A round ✕ and the title stay put at its top left, its
// rows scroll when there are more than its height holds, and an optional footer stays under them.
// A tap outside, Android's back or Esc closes it.
import { useRef, type ComponentRef, type ReactNode } from 'react'
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native'
import { usePodOverlayFocus, type PodFocusTarget } from './PodOverlay'
import { usePodKeyboardHeight } from './use-pod-keyboard'
import { CloseIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, POD_TWO_PANE_MIN_WIDTH, usePodTheme } from './pod-theme'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

export function PodSheet({
  title,
  onClose,
  children,
  full,
  footer,
  bottomInset = 0,
  topInset = 0,
  origin,
  testID
}: {
  title: string
  onClose: () => void
  children: ReactNode
  /** Rows kept under the scrolling ones (a sheet's own actions). */
  footer?: ReactNode
  /** A near full-screen card, for the HTML document and image viewers. */
  full?: boolean
  /** The home indicator / gesture bar: the sheet's last row stays above it. */
  bottomInset?: number
  topInset?: number
  origin: PodFocusTarget
  testID?: string
}) {
  const theme = usePodTheme()
  const { width, height, fontScale } = useWindowDimensions()
  const keyboard = usePodKeyboardHeight()
  const lift = keyboard > 0 ? keyboard + (Platform.OS === 'android' ? bottomInset : 0) : 0
  const safeBottom = lift > 0 ? 0 : bottomInset
  const scrollFooter = height - topInset - lift < 340 * Math.max(1, fontScale)
  const close = useRef<ComponentRef<typeof View>>(null)
  usePodOverlayFocus(() => close.current, origin)
  const footerView =
    footer && !full ? (
      <View style={[styles.footer, { borderTopColor: theme.border }]}>{footer}</View>
    ) : null
  const centred = !full && width >= POD_TWO_PANE_MIN_WIDTH
  usePodDismiss(onClose, POD_LAYER.sheet)
  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} testID={testID}>
      <Pressable
        tabIndex={-1}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.backdrop }]}
      />
      <View
        pointerEvents="box-none"
        style={[
          StyleSheet.absoluteFill,
          styles.position,
          centred && styles.positionCentred,
          { top: topInset, bottom: lift }
        ]}
      >
        <View
          accessibilityRole={Platform.OS === 'web' ? 'dialog' : undefined}
          aria-modal
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
            full
              ? [styles.full, { marginBottom: 14 + safeBottom }]
              : centred
                ? styles.centred
                : [styles.bottom, { paddingBottom: 14 + safeBottom }]
          ]}
        >
          <View style={styles.titleRow}>
            <Pressable
              ref={close}
              testID={testID ? `${testID}-close` : undefined}
              accessibilityRole="button"
              accessibilityLabel="閉じる"
              hitSlop={6}
              onPress={onClose}
              style={[styles.close, { backgroundColor: theme.surfaceSoft }]}
            >
              <CloseIcon color={theme.ink} size={15} />
            </Pressable>
            <Text
              numberOfLines={1}
              accessibilityRole="header"
              style={[styles.title, { color: theme.ink }]}
            >
              {title}
            </Text>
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
              {scrollFooter ? footerView : null}
            </ScrollView>
          )}
          {scrollFooter ? null : footerView}
        </View>
      </View>
    </View>
  )
}

export function PodSheetRow({
  icon,
  label,
  detail,
  trailing,
  trailingAccent,
  control,
  stacked,
  current,
  onPress,
  disabled,
  testID
}: {
  /** A small icon in a round tile at the row's left. */
  icon?: (color: string) => ReactNode
  label: string
  detail?: string | null
  trailing?: string | null
  /** The trailing word is a Needs you mark. */
  trailingAccent?: boolean
  /** A control on the right in place of a trailing word (the theme's choices). */
  control?: ReactNode
  /** The control sits on a line of its own under the label (usePodStackedControl). */
  stacked?: boolean
  /** The row is what's open now. */
  current?: boolean
  onPress?: (event: GestureResponderEvent) => void
  disabled?: boolean
  testID?: string
}) {
  const theme = usePodTheme()
  const line = (
    <>
      {icon ? (
        <View
          style={[
            styles.rowIcon,
            { backgroundColor: current ? theme.surfaceHover : theme.surfaceSoft }
          ]}
        >
          {icon(current ? theme.ink : theme.ink2)}
        </View>
      ) : null}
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
            { color: trailingAccent ? theme.statusAccent : theme.ink3 },
            trailingAccent && styles.rowTrailingAccent
          ]}
        >
          {trailing}
        </Text>
      ) : null}
    </>
  )
  const content =
    stacked && control ? (
      <View style={styles.rowStack}>
        <View style={styles.rowLine}>{line}</View>
        <View style={styles.rowControl}>{control}</View>
      </View>
    ) : (
      <>
        {line}
        {control}
      </>
    )
  // A row that only reports (or holds its own control) is no button: a disabled one would mark
  // the control inside it as disabled too.
  if (!onPress) {
    return (
      <View testID={testID} style={[styles.row, current && { backgroundColor: theme.surfaceSoft }]}>
        {content}
      </View>
    )
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={current ? { selected: true } : undefined}
      style={({ pressed }) => [
        styles.row,
        (pressed || current) && { backgroundColor: theme.surfaceSoft }
      ]}
    >
      {content}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  layer: { zIndex: 40 },
  position: { justifyContent: 'flex-end', alignItems: 'center' },
  positionCentred: { justifyContent: 'center', padding: 24 },
  sheet: {
    width: '100%',
    paddingHorizontal: 12,
    paddingTop: 14,
    borderWidth: StyleSheet.hairlineWidth * 2
  },
  bottom: {
    maxWidth: 560,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomWidth: 0,
    maxHeight: '82%'
  },
  centred: { maxWidth: 440, borderRadius: 28, paddingBottom: 14, maxHeight: '86%' },
  full: {
    width: '96%',
    maxWidth: 900,
    height: '88%',
    borderRadius: 28,
    paddingBottom: 12
  },
  fullBody: { flex: 1, borderRadius: 16, overflow: 'hidden' },
  // Shrinks to what's left of the sheet's height under the title, then scrolls.
  scroll: { flexGrow: 0, flexShrink: 1 },
  footer: { flexShrink: 0, marginTop: 6, paddingTop: 6, borderTopWidth: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
    paddingHorizontal: 2
  },
  title: { fontSize: 17, fontWeight: '600', flex: 1, letterSpacing: -0.1 },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: POD_MIN_TAP_TARGET + 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 16
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  rowStack: { flex: 1, minWidth: 0 },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowControl: { marginTop: 6 },
  rowBody: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 15.5 },
  rowLabelCurrent: { fontWeight: '600' },
  rowDetail: { fontSize: 12.5, marginTop: 2 },
  rowTrailing: { fontSize: 13, flexShrink: 0, maxWidth: '45%' },
  rowTrailingAccent: { fontWeight: '600' }
})
