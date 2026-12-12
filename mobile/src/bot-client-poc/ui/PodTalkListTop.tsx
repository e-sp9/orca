// The top of the talk list. Normally floating circles: the host this phone talks to (its dot says
// whether it is connected; a tap opens the host, theme and refresh sheet), beside it the host's AI
// usage (a dot when a window runs low or hits its limit; a tap opens 使用量とリミット), and alone on
// the right ＋, which opens the 新規作成 sheet (a new chat with a bot picked there, or a section).
// On the search screen the filter chips take their place, in one row that scrolls sideways.
import { useMemo } from 'react'
import {
  type GestureResponderEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { PodHostLink } from '../core/pod-chat-model'
import type { PodListFilter } from '../core/pod-bot-list'
import { PodDemoTag } from './PodDemoTag'
import { DesktopIcon, GaugeIcon, PlusIcon } from './PodIcons'
import {
  POD_MIN_TAP_TARGET,
  POD_TOUCH,
  podFloatShadow,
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
  /** Beside an open chat: the host's name sits by its button (the chat carries the DEMO tag). */
  wide: boolean
  canvas: string
  host: PodHostLink
  onOpenHost: (event: GestureResponderEvent) => void
  /** The usage button, where the host tells its usage. */
  usage?: PodTalkListUsage | null
  /** The 新規作成 sheet (or one it led to) is open. */
  newOpen: boolean
  onOpenNew: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const hostDot =
    props.host.state === 'connected'
      ? theme.online
      : props.host.state === 'connecting'
        ? theme.accent
        : theme.ink3
  return (
    <View style={styles.top}>
      <Pressable
        testID="pod-host-button"
        accessibilityRole="button"
        accessibilityLabel={`接続先 ${props.host.name} と設定`}
        onPress={props.onOpenHost}
        style={styles.target}
      >
        <View style={[styles.circle, podFloatShadow(theme)]}>
          <DesktopIcon color={theme.ink} size={19} />
          <View style={[styles.hostDot, { backgroundColor: hostDot, borderColor: props.canvas }]} />
        </View>
      </Pressable>
      {props.usage ? (
        <UsageButton usage={props.usage} canvas={props.canvas} styles={styles} />
      ) : null}
      {props.wide ? (
        <Text numberOfLines={1} style={styles.hostName}>
          {props.host.name}
        </Text>
      ) : (
        <View style={styles.middle}>{props.host.path === 'mock' ? <PodDemoTag /> : null}</View>
      )}
      <Pressable
        testID="pod-new-open"
        accessibilityRole="button"
        accessibilityLabel="新規作成"
        accessibilityHint="新しいチャットやセクションを作ります"
        accessibilityState={{ expanded: props.newOpen }}
        onPress={props.onOpenNew}
        style={styles.target}
      >
        <View style={[styles.circle, podFloatShadow(theme)]}>
          <PlusIcon color={theme.ink} size={20} />
        </View>
      </Pressable>
    </View>
  )
}

function UsageButton({
  usage,
  canvas,
  styles
}: {
  usage: PodTalkListUsage
  canvas: string
  styles: ReturnType<typeof createStyles>
}) {
  const theme = usePodTheme()
  const dot = usage.dot === 'limit' ? theme.danger : usage.dot === 'warning' ? theme.accent : null
  return (
    <Pressable
      testID="pod-usage-open"
      accessibilityRole="button"
      accessibilityLabel={usage.label}
      accessibilityState={{ expanded: usage.open }}
      onPress={usage.onOpen}
      style={styles.target}
    >
      <View style={[styles.circle, podFloatShadow(theme)]}>
        <GaugeIcon color={theme.ink} size={20} />
        {dot ? (
          <View
            testID={`pod-usage-dot-${usage.dot}`}
            style={[styles.usageDot, { backgroundColor: dot, borderColor: canvas }]}
          />
        ) : null}
      </View>
    </Pressable>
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
    { filter: 'all', label: 'すべて', count: null },
    { filter: 'needs-you', label: '要確認', count: props.needsTotal },
    { filter: 'working', label: '実行中', count: props.workingTotal }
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
            accessibilityState={{ selected: active }}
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
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 8
    },
    middle: { flex: 1, flexDirection: 'row', alignItems: 'center' },
    hostName: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '500', color: theme.ink2 },
    target: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    circle: {
      width: POD_TOUCH,
      height: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    usageDot: {
      position: 'absolute',
      right: 1,
      top: 1,
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 2
    },
    hostDot: {
      position: 'absolute',
      right: 1,
      bottom: 1,
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 2
    },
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
