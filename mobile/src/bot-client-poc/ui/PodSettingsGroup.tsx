// A profile's grouped rows, as phone settings draw them: one rounded card per group with a thin
// line between its rows, each row an icon, a label and what it holds on the right (a state in
// words, a chevron, a switch, or the theme's three choices). Also the quiet heading above a group
// and the small note under it.
import { chatJa } from '../locales/pod-chat-ja'
import { useState, type ReactNode } from 'react'
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native'
import { POD_THEME_CHOICES, type PodThemeChoice } from '../core/pod-bot-profile'
import { ChevronRightIcon } from './PodMenuIcons'
import { podPressKeys } from './pod-press-keys'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

/**
 * A wide control (the theme's three choices) takes a line of its own under its label where the
 * two can't share one: a narrow phone, or a large text size. Decided here rather than left to
 * wrapping, which squeezes the label onto two lines first.
 */
export function usePodStackedControl(): boolean {
  const { width, fontScale } = useWindowDimensions()
  return fontScale > 1.15 || width < 380
}

export function PodGroup({ children }: { children: ReactNode }) {
  const theme = usePodTheme()
  return (
    <View style={[styles.group, { backgroundColor: theme.group, borderColor: theme.groupBorder }]}>
      {children}
    </View>
  )
}

export function PodGroupHeading({ children }: { children: string }) {
  const theme = usePodTheme()
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: theme.ink3 }]}>
      {children}
    </Text>
  )
}

export function PodGroupNote({ children, live }: { children: string; live?: boolean }) {
  const theme = usePodTheme()
  return (
    <Text
      accessibilityLiveRegion={live ? 'polite' : undefined}
      style={[styles.note, { color: theme.ink3 }]}
    >
      {children}
    </Text>
  )
}

export function PodGroupRow({
  icon,
  label,
  value,
  valueAccent,
  chevron,
  control,
  stacked,
  first,
  onPress,
  accessibilityRole,
  accessibilityState,
  accessibilityLabel,
  testID,
  disabled
}: {
  icon: (color: string) => ReactNode
  label: string
  /** The row's state in words, on the right. */
  value?: string | null
  /** The state is a Needs you count. */
  valueAccent?: boolean
  /** The row opens something. */
  chevron?: boolean
  /** A switch or the theme's choices, in place of a state. */
  control?: ReactNode
  /** The control sits on a line of its own under the label (usePodStackedControl). */
  stacked?: boolean
  /** The group's first row has no line above it. */
  first?: boolean
  disabled?: boolean
  accessibilityLabel?: string
  testID?: string
} & (
  | {
      accessibilityRole: 'switch'
      accessibilityState: { checked: boolean }
      onPress: () => void
    }
  | {
      accessibilityRole?: 'button'
      accessibilityState?: never
      onPress?: (event: GestureResponderEvent) => void
    }
)) {
  const theme = usePodTheme()
  const content = (
    <>
      <View style={styles.icon}>{icon(theme.ink2)}</View>
      <View
        style={[
          styles.body,
          accessibilityRole === 'switch' && styles.switchBody,
          stacked && styles.bodyStacked,
          !first && styles.bodyLined,
          !first && { borderTopColor: theme.groupLine }
        ]}
      >
        <Text
          style={[
            styles.label,
            accessibilityRole === 'switch' && styles.switchLabel,
            stacked && styles.labelStacked,
            { color: theme.ink }
          ]}
        >
          {label}
        </Text>
        {value ? (
          <Text
            numberOfLines={1}
            style={[
              styles.value,
              { color: valueAccent ? theme.statusAccent : theme.ink3 },
              valueAccent && styles.valueAccent
            ]}
          >
            {value}
          </Text>
        ) : null}
        {stacked && control ? <View style={styles.controlStacked}>{control}</View> : control}
        {chevron ? <ChevronRightIcon color={theme.ink3} /> : null}
      </View>
    </>
  )
  // A row that only reports (or holds its own control) is no button: a disabled one would mark
  // the control inside it as disabled too.
  if (!onPress) {
    return (
      <View testID={testID} style={styles.row}>
        {content}
      </View>
    )
  }
  const webSwitch = Platform.OS === 'web' && accessibilityRole === 'switch'
  return (
    <Pressable
      {...(webSwitch && !disabled ? podPressKeys(onPress, 'switch') : undefined)}
      testID={testID}
      onPress={onPress}
      accessibilityRole={accessibilityRole ?? 'button'}
      aria-checked={webSwitch ? accessibilityState.checked : undefined}
      disabled={disabled}
      accessibilityState={webSwitch ? undefined : { ...accessibilityState, disabled }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.row,
        disabled && styles.disabled,
        pressed && { backgroundColor: theme.surfaceHover }
      ]}
    >
      {content}
    </Pressable>
  )
}

/** A switch drawn here, so it looks the same on Android, iOS and the web preview: on, the track
 *  takes the open bot's theme colour. The row around it is what gets pressed. */
export function PodSwitch({ on, testID }: { on: boolean; testID?: string }) {
  const theme = usePodTheme()
  return (
    <View
      testID={testID}
      style={[styles.track, { backgroundColor: on ? theme.tint : theme.switchOff }]}
    >
      <View
        style={[
          styles.knob,
          { backgroundColor: on ? theme.onTint : theme.switchKnob },
          on ? styles.knobOn : styles.knobOff
        ]}
      />
    </View>
  )
}

/** The room the three choices need side by side at this text size, and what a row leaves them. */
function podSegmentsCrowded(width: number, fontScale: number): boolean {
  const letters = POD_THEME_CHOICES.reduce((sum, each) => sum + each.label.length, 0)
  const needed = letters * 13 * fontScale + POD_THEME_CHOICES.length * 18 + 6
  return needed > width - 100
}

/**
 * システム / ライト / ダーク: the theme in use is the filled one. Side by side where the three fit
 * on one line; where they don't (a narrow phone at a large text size) they stand in one column,
 * each the full width, instead of breaking into two and one.
 */
export function PodThemeSegments({
  choice,
  onChoice,
  testID
}: {
  choice: PodThemeChoice
  onChoice: (choice: PodThemeChoice) => void
  testID: string
}) {
  const theme = usePodTheme()
  const { width, fontScale } = useWindowDimensions()
  // The first frame goes by an estimate; a choice that still lands on a second line settles it.
  const windowKey = `${width}:${fontScale}`
  const [wrapped, setWrapped] = useState<string | null>(null)
  const column = wrapped === windowKey || podSegmentsCrowded(width, fontScale)
  return (
    <View
      accessibilityRole="radiogroup"
      testID={testID}
      style={[
        styles.segments,
        column && styles.segmentsColumn,
        { backgroundColor: theme.surfaceSoft }
      ]}
    >
      {POD_THEME_CHOICES.map((each) => {
        const selected = each.choice === choice
        const pick = () => onChoice(each.choice)
        return (
          <Pressable
            key={each.choice}
            testID={`${testID}-${each.choice}`}
            accessibilityRole="radio"
            aria-checked={selected}
            accessibilityState={{ checked: selected }}
            accessibilityLabel={chatJa.appearanceNamed(each.label)}
            onPress={pick}
            {...podPressKeys(pick, 'radio')}
            onLayout={(event) => {
              if (!column && event.nativeEvent.layout.y > SEGMENTS_PADDING + 2) {
                setWrapped(windowKey)
              }
            }}
            style={[
              styles.segment,
              column && styles.segmentColumn,
              selected && { backgroundColor: theme.pillButton }
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                { color: selected ? theme.pillButtonText : theme.ink2 },
                selected && styles.segmentTextOn
              ]}
            >
              {each.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const SEGMENTS_PADDING = 3

const styles = StyleSheet.create({
  group: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  heading: { fontSize: 13, paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8 },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingTop: 9 },
  row: { flexDirection: 'row', alignItems: 'stretch', paddingLeft: 16 },
  icon: { width: 24, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  // The line between rows starts at the label, as phone settings rule their lists.
  body: {
    flex: 1,
    minWidth: 0,
    minHeight: POD_MIN_TAP_TARGET + 6,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'flex-end',
    columnGap: 8,
    rowGap: 4,
    paddingRight: 14,
    paddingVertical: 8
  },
  disabled: { opacity: 0.5 },
  switchBody: { flexWrap: 'nowrap' },
  switchLabel: { fontSize: 15 },
  bodyStacked: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
    justifyContent: 'center',
    paddingVertical: 10
  },
  bodyLined: { borderTopWidth: 1 },
  label: { flexGrow: 1, flexShrink: 1, fontSize: 16, letterSpacing: 0.1 },
  labelStacked: { flexGrow: 0 },
  controlStacked: { marginTop: 4 },
  value: { flexShrink: 1, fontSize: 15, textAlign: 'right' },
  valueAccent: { fontWeight: '600' },
  track: { width: 50, height: 30, borderRadius: 15, justifyContent: 'center', flexShrink: 0 },
  knob: { position: 'absolute', width: 24, height: 24, borderRadius: 12 },
  knobOn: { right: 3 },
  knobOff: { left: 3 },
  segments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignSelf: 'flex-end',
    maxWidth: '100%',
    borderRadius: 16,
    padding: SEGMENTS_PADDING
  },
  segmentsColumn: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    justifyContent: 'flex-start',
    alignSelf: 'stretch',
    gap: 2
  },
  segmentColumn: { alignSelf: 'stretch' },
  segment: {
    minHeight: POD_MIN_TAP_TARGET,
    maxWidth: '100%',
    borderRadius: 13,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  segmentText: { fontSize: 13 },
  segmentTextOn: { fontWeight: '600' }
})
