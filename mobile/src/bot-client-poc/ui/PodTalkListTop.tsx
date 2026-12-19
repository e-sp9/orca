import { listJa } from '../locales/pod-list-ja'
import { useMemo } from 'react'
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { PodHostLink } from '../core/pod-chat-model'
import type { PodListFilter } from '../core/pod-bot-list'
import { SaboLogo, Sweep } from './PodVector'
import Svg, { Path } from 'react-native-svg'
import { PodDemoTag } from './PodDemoTag'
import { DesktopIcon, GaugeIcon, ChevronDownIcon } from './PodIcons'
import {
  POD_MIN_TAP_TARGET,
  POD_TOUCH,
  SABO_BLACK,
  POD_DARK,
  usePodTheme,
  type PodTheme
} from './pod-theme'

export type PodTalkListUsage = {
  dot: 'none' | 'warning' | 'limit'
  label: string
  open: boolean
  onOpen: (event: GestureResponderEvent) => void
}

export function PodTalkListTop(props: {
  demo?: boolean
  host: PodHostLink
  onOpenHost: (event: GestureResponderEvent) => void
  /** The usage button, where the host tells its usage. */
  usage?: PodTalkListUsage | null
  onNotifications?: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const usage = props.usage
  const dot = usage?.dot === 'limit' ? POD_DARK.danger : POD_DARK.accent
  return (
    <View style={styles.top}>
      <Sweep />
      <View style={styles.leading}>
        <View style={styles.brand}>
          <SaboLogo scale={props.demo ? 0.93 : 1} />
          {props.demo ? <PodDemoTag /> : null}
        </View>
        <Pressable
          testID="pod-host-button"
          accessibilityRole="button"
          accessibilityLabel={listJa.hostSettings(props.host.name)}
          onPress={props.onOpenHost}
          style={styles.host}
        >
          <DesktopIcon color={POD_DARK.ink} size={16} />
          <Text numberOfLines={1} style={styles.hostName}>
            {props.host.name}
          </Text>
          <View
            style={[
              styles.hostDot,
              {
                backgroundColor:
                  props.host.state === 'connected'
                    ? POD_DARK.online
                    : props.host.state === 'connecting'
                      ? POD_DARK.accent
                      : POD_DARK.ink2
              }
            ]}
          />
          <ChevronDownIcon color={POD_DARK.ink} size={12} />
        </Pressable>
      </View>
      {usage ? (
        <Pressable
          testID="pod-usage-open"
          accessibilityRole="button"
          accessibilityLabel={usage.label}
          accessibilityState={{ expanded: usage.open }}
          onPress={usage.onOpen}
          style={styles.target}
        >
          <GaugeIcon color={POD_DARK.ink} size={22} />
          {usage.dot !== 'none' ? (
            <View
              testID={`pod-usage-dot-${usage.dot}`}
              style={[styles.usageDot, { backgroundColor: dot }]}
            />
          ) : null}
        </Pressable>
      ) : null}
      {props.onNotifications ? (
        <Pressable
          testID="pod-notify-open"
          accessibilityRole="button"
          accessibilityLabel={listJa.notifications}
          onPress={props.onNotifications}
          style={styles.target}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path
              d="M4 17C8 12 3 5 12 4C21 5 16 12 20 17ZM10 20Q12 23 14 20M12 2V4"
              fill="none"
              stroke={POD_DARK.ink}
              strokeWidth={1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
      ) : null}
    </View>
  )
}

export function PodTalkListFilters(props: {
  filter: PodListFilter
  needsTotal: number
  workingTotal: number
  workingIncomplete: boolean
  onFilter: (filter: PodListFilter) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const chips: { filter: PodListFilter; label: string; count: number | null }[] = [
    { filter: 'all', label: listJa.all, count: null },
    { filter: 'needs-you', label: listJa.needsYou, count: props.needsTotal },
    { filter: 'working', label: listJa.running, count: props.workingTotal }
  ]
  return (
    <ScrollView
      horizontal
      testID="pod-search-filters"
      style={styles.chipScroll}
      contentContainerStyle={styles.chipRow}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {chips.map((chip) => {
        const active = props.filter === chip.filter
        const partial = chip.filter === 'working' && props.workingIncomplete
        const caption = chip.count === null ? chip.label : `${chip.label} ${chip.count}`
        const label = partial ? `${chip.label}（一部の実行状況を取得できません）` : caption
        return (
          <Pressable
            key={chip.filter}
            testID={`pod-filter-${chip.filter}`}
            accessibilityRole="button"
            accessibilityState={Platform.OS === 'web' ? undefined : { selected: active }}
            aria-pressed={Platform.OS === 'web' ? active : undefined}
            accessibilityLabel={label}
            hitSlop={4}
            onPress={() => props.onFilter(chip.filter)}
            style={[styles.chip, active && styles.chipActive]}
          >
            {chip.filter === 'needs-you' && chip.count ? <View style={styles.chipDot} /> : null}
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {partial ? (chip.count ? `${caption}+` : `${chip.label} —`) : caption}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    top: {
      flexDirection: 'row',
      backgroundColor: SABO_BLACK,
      paddingLeft: 16,
      paddingRight: 6,
      paddingTop: 5,
      overflow: 'hidden'
    },
    leading: { flex: 1, minWidth: 0 },
    brand: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
    host: {
      flexDirection: 'row',
      gap: 7,
      alignItems: 'center',
      minHeight: 48,
      paddingBottom: 7,
      alignSelf: 'flex-start',
      maxWidth: '100%'
    },
    hostName: { color: POD_DARK.ink, fontSize: 13, fontWeight: '600', flexShrink: 1 },
    hostDot: { width: 7, height: 7, borderRadius: 4 },
    target: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      alignItems: 'center',
      justifyContent: 'center'
    },
    usageDot: { position: 'absolute', right: 7, top: 7, width: 9, height: 9, borderRadius: 5 },
    chipScroll: { flexGrow: 0, flexShrink: 0 },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 8
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      height: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      paddingHorizontal: 17,
      backgroundColor: theme.surfaceHover
    },
    chipActive: { backgroundColor: theme.pillButton },
    chipText: { fontSize: 14.5, fontWeight: '500', color: theme.ink },
    chipTextActive: { color: theme.pillButtonText },
    chipDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: theme.accent }
  })
}
