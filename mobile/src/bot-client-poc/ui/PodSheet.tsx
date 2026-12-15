// A sheet drawn inside the app's own root view (no native Modal), so it behaves the same on a
// phone, an unfolded Fold and the web preview. On a phone it rises from the bottom under large
// round corners; from two panes up it is a card in the middle of the screen, so it never hangs off
// the seam between the list and the chat. A round ✕ and the title stay put at its top left, its
// rows scroll when there are more than its height holds, and an optional footer stays under them.
// A tap outside, Android's back or Esc closes it. A sheet opened from another one has ‹ in the ✕'s
// place (the ✕ moves to the right): ‹, Android's back and Esc go back one sheet.
import { chatJa } from '../locales/pod-chat-ja'
import {
  useRef,
  type ComponentProps,
  type ComponentRef,
  type ReactElement,
  type ReactNode
} from 'react'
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
import { BackIcon, CloseIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, POD_TWO_PANE_MIN_WIDTH, usePodTheme } from './pod-theme'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

/**
 * How wide a sheet's rows are for a window this wide, before the sheet is laid out: what a sheet's
 * own grid goes by on its first frame, so it never starts on the wrong number of columns.
 */
export function podSheetBodyWidth(windowWidth: number): number {
  const sheet =
    windowWidth >= POD_TWO_PANE_MIN_WIDTH
      ? Math.min(SHEET_CENTRED_MAX, windowWidth - 2 * SHEET_CENTRED_MARGIN)
      : Math.min(SHEET_BOTTOM_MAX, windowWidth)
  return Math.max(0, sheet - 2 * SHEET_PADDING - 2)
}

const SHEET_PADDING = 12
const SHEET_BOTTOM_MAX = 560
const SHEET_CENTRED_MAX = 440
const SHEET_CENTRED_MARGIN = 24

export function PodSheet({
  title,
  subtitle,
  onClose,
  children,
  full,
  footer,
  toolbar,
  fixedHeight,
  expanded,
  bottomInset = 0,
  topInset = 0,
  origin,
  scroll,
  onBack,
  testID
}: {
  title: string
  subtitle?: string
  onClose: () => void
  /** Back to the sheet this one was opened from. */
  onBack?: () => void
  children: ReactNode
  /** Rows kept under the scrolling ones (a sheet's own actions). */
  footer?: ReactNode
  toolbar?: ReactElement | null
  expanded?: boolean
  fixedHeight?: boolean
  /** A near full-screen card, for the HTML document and image viewers. */
  full?: boolean
  /** The home indicator / gesture bar: the sheet's last row stays above it. */
  bottomInset?: number
  topInset?: number
  origin: PodFocusTarget
  /** For a sheet whose rows can be dragged: its scroll view, and the scroll held still. */
  scroll?: Partial<ComponentProps<typeof ScrollView>> & {
    ref?: (node: ComponentRef<typeof ScrollView> | null) => void
  }
  testID?: string
}) {
  const theme = usePodTheme()
  const { width, height, fontScale } = useWindowDimensions()
  const keyboard = usePodKeyboardHeight()
  const lift = keyboard > 0 ? keyboard + (Platform.OS === 'android' ? bottomInset : 0) : 0
  const safeBottom = lift > 0 ? 0 : bottomInset
  const scrollFooter = height - topInset - lift < 340 * Math.max(1, fontScale)
  const close = useRef<ComponentRef<typeof View>>(null)
  const closeButton = (
    <Pressable
      ref={onBack ? undefined : close}
      testID={testID ? `${testID}-close` : undefined}
      accessibilityRole="button"
      accessibilityLabel={chatJa.close}
      onPress={onClose}
      style={styles.close}
    >
      <View style={[styles.closeFace, { backgroundColor: theme.surfaceSoft }]}>
        <CloseIcon color={theme.ink} size={15} />
      </View>
    </Pressable>
  )
  usePodOverlayFocus(() => close.current, origin)
  const footerView =
    footer && !full ? (
      <View style={[styles.footer, { borderTopColor: theme.border }]}>{footer}</View>
    ) : null
  const centred = !full && width >= POD_TWO_PANE_MIN_WIDTH
  usePodDismiss(onBack ?? onClose, POD_LAYER.sheet)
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
          accessibilityLabel={subtitle ? `${title}：${subtitle}` : title}
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
            full
              ? [styles.full, { marginBottom: 14 + safeBottom }]
              : centred
                ? styles.centred
                : [styles.bottom, { paddingBottom: 14 + safeBottom }],
            expanded && styles.expanded,
            fixedHeight && (centred ? styles.historyCentred : styles.historyBottom),
            fixedHeight && lift > 0 && styles.historyKeyboard
          ]}
        >
          <View style={[styles.titleRow, onBack && styles.titleRowWithBack]}>
            {onBack ? (
              <Pressable
                ref={close}
                testID={testID ? `${testID}-back` : undefined}
                accessibilityRole="button"
                accessibilityLabel={chatJa.back}
                onPress={onBack}
                style={styles.close}
              >
                <View style={[styles.closeFace, { backgroundColor: theme.surfaceSoft }]}>
                  <BackIcon color={theme.ink} size={16} />
                </View>
              </Pressable>
            ) : (
              closeButton
            )}
            <View style={styles.titleBody}>
              <Text
                numberOfLines={onBack || toolbar ? 2 : 1}
                accessibilityRole="header"
                style={[styles.title, { color: theme.ink }]}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: theme.ink3 }]}>{subtitle}</Text>
              ) : null}
            </View>
            {onBack ? closeButton : null}
          </View>
          {toolbar}
          {full ? (
            <View style={styles.fullBody}>{children}</View>
          ) : (
            <ScrollView
              style={[styles.scroll, fixedHeight && styles.historyScroll]}
              testID={testID ? `${testID}-scroll` : undefined}
              keyboardShouldPersistTaps="handled"
              {...scroll}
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
  multiline,
  trailing,
  trailingAccent,
  control,
  stacked,
  current,
  checked,
  onPress,
  disabled,
  busy,
  accessibilityLabel,
  testID
}: {
  /** A small icon in a round tile at the row's left. */
  icon?: (color: string) => ReactNode
  label: string
  detail?: string | null
  multiline?: boolean
  trailing?: string | null
  /** The trailing word is a Needs you mark. */
  trailingAccent?: boolean
  /** A control on the right in place of a trailing word (the theme's choices). */
  control?: ReactNode
  /** The control sits on a line of its own under the label (usePodStackedControl). */
  stacked?: boolean
  /** The row is what's open now. */
  current?: boolean
  checked?: boolean
  onPress?: (event: GestureResponderEvent) => void
  disabled?: boolean
  /** What the row started is under way. */
  busy?: boolean
  /** What a screen reader says in place of the row's words. */
  accessibilityLabel?: string
  testID?: string
}) {
  const theme = usePodTheme()
  const line = (
    <>
      {icon ? (
        <View
          style={[
            styles.rowIcon,
            disabled && styles.rowDisabled,
            { backgroundColor: current ? theme.surfaceHover : theme.surfaceSoft }
          ]}
        >
          {icon(current ? theme.ink : theme.ink2)}
        </View>
      ) : null}
      <View style={styles.rowBody}>
        <Text
          numberOfLines={multiline ? 2 : 1}
          style={[
            styles.rowLabel,
            { color: theme.ink },
            current && styles.rowLabelCurrent,
            disabled && styles.rowDisabled
          ]}
        >
          {label}
        </Text>
        {detail ? (
          <Text numberOfLines={multiline ? 2 : 1} style={[styles.rowDetail, { color: theme.ink3 }]}>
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
            trailingAccent && styles.rowTrailingAccent,
            disabled && styles.rowDisabled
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
      accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
      aria-checked={checked}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        ...(checked === undefined ? { selected: current } : { checked }),
        ...(disabled ? { disabled: true } : {}),
        ...(busy ? { busy: true } : {})
      }}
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
  positionCentred: { justifyContent: 'center', padding: SHEET_CENTRED_MARGIN },
  sheet: {
    width: '100%',
    paddingHorizontal: SHEET_PADDING,
    paddingTop: 14,
    borderWidth: 1
  },
  bottom: {
    maxWidth: SHEET_BOTTOM_MAX,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderBottomWidth: 0,
    maxHeight: '82%'
  },
  centred: { maxWidth: SHEET_CENTRED_MAX, borderRadius: 18, paddingBottom: 14, maxHeight: '86%' },
  expanded: { maxHeight: '96%' },
  full: {
    width: '96%',
    maxWidth: 900,
    height: '88%',
    borderRadius: 18,
    paddingBottom: 12
  },
  historyCentred: { height: '86%' },
  historyBottom: { height: '82%' },
  historyKeyboard: { maxHeight: '100%', height: '100%' },
  historyScroll: { flexGrow: 1 },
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
  titleRowWithBack: { gap: 6 },
  titleBody: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 17, fontWeight: '600', letterSpacing: -0.1 },
  subtitle: { fontSize: 13.5, lineHeight: 20 },
  close: {
    width: POD_MIN_TAP_TARGET,
    height: POD_MIN_TAP_TARGET,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  closeFace: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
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
  rowDisabled: { opacity: 0.42 },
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
