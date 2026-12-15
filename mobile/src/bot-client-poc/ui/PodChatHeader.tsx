import { chatJa } from '../locales/pod-chat-ja'
import Svg, { Path } from 'react-native-svg'
import { useMemo } from 'react'
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph, PodThread } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'

import { BackIcon, SearchIcon, MoreIcon, SidebarIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

export const POD_CHAT_HEADER_ROW = POD_MIN_TAP_TARGET

export function PodChatHeader(props: {
  top: number
  bot: PodBot
  glyph: PodGlyph
  thread: PodThread | null
  /** Beside the list (two panes): the lead pill shows or hides the list instead of going back. */
  sidebar: { open: boolean; onToggle: () => void } | null
  /** What waits on the person outside this chat. */
  needsElsewhere: number
  demo: boolean
  onSearch: (event: GestureResponderEvent) => void
  onHistory: (event: GestureResponderEvent) => void
  historyLabel: string
  onBack: () => void
  onOpenProfile: (event: GestureResponderEvent) => void
  /** The … menu is open under its button. */
  menuOpen: boolean
  onOpenMenu: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { sidebar } = props
  const homeThread = props.thread?.home ?? true
  const count = sidebar?.open ? 0 : props.needsElsewhere
  const label = sidebar ? (sidebar.open ? '一覧を隠す' : '一覧を表示') : '一覧に戻る'
  return (
    <View style={[styles.header, { top: props.top }]} pointerEvents="box-none">
      <View style={styles.left} pointerEvents="box-none">
        <Pressable
          testID={sidebar ? 'pod-sidebar-toggle' : 'pod-back'}
          accessibilityRole="button"
          accessibilityLabel={count > 0 ? chatJa.otherNeeds(label, count) : label}
          accessibilityState={sidebar ? { expanded: sidebar.open } : undefined}
          onPress={sidebar ? sidebar.onToggle : props.onBack}
          style={[styles.lead, count > 0 && styles.leadCounted]}
        >
          {sidebar ? <SidebarIcon color={theme.ink} /> : <BackIcon color={theme.ink} />}
          {count > 0 ? (
            <View style={styles.leadBadge} testID="pod-back-needs-count">
              <Text allowFontScaling={false} style={styles.leadBadgeText}>
                {count > 99 ? '99+' : String(count)}
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          testID="pod-bot-pill"
          accessibilityRole="button"
          accessibilityLabel={chatJa.profile(props.bot.name)}
          onPress={props.onOpenProfile}
          style={[styles.botPill]}
        >
          <PodBotGlyph glyph={props.glyph} size={28} ringColor={theme.floating} />
          <View style={styles.botPillText}>
            <Text numberOfLines={1} style={styles.botPillName}>
              {props.bot.name}
            </Text>
            {props.demo ? (
              <Text allowFontScaling={false} style={styles.demo}>
                {chatJa.demo}
              </Text>
            ) : homeThread ? null : (
              <Text numberOfLines={1} style={styles.botPillThread}>
                {props.thread?.title}
              </Text>
            )}
          </View>
        </Pressable>
      </View>
      <View style={styles.right} pointerEvents="box-none">
        <Pressable
          testID="pod-chat-search-open"
          accessibilityRole="button"
          accessibilityLabel={chatJa.searchChat}
          onPress={props.onSearch}
          style={styles.circle}
        >
          <SearchIcon color={theme.ink} size={20} />
        </Pressable>
        <Pressable
          testID="pod-quick-all"
          accessibilityRole="button"
          accessibilityLabel={props.historyLabel}
          onPress={props.onHistory}
          style={styles.circle}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path
              d="M3 4V10H9 M3 10A9 9 0 1 1 4 16 M12 7V12L16 14"
              stroke={theme.ink}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </Pressable>
        <Pressable
          testID="pod-chat-menu"
          accessibilityRole="button"
          accessibilityLabel={chatJa.menu}
          accessibilityState={{ expanded: props.menuOpen }}
          onPress={props.onOpenMenu}
          style={[styles.circle]}
        >
          <MoreIcon color={theme.ink} />
        </Pressable>
      </View>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  const row = POD_CHAT_HEADER_ROW
  return StyleSheet.create({
    header: {
      position: 'absolute',
      left: 0,
      backgroundColor: theme.bg,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 0
    },
    left: { flexDirection: 'row', alignItems: 'center', gap: 0, flexShrink: 1 },
    right: { flexDirection: 'row', alignItems: 'center', gap: 0, flexShrink: 0 },
    circle: {
      width: row,
      height: row,
      borderRadius: row / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    // A circle on its own; a pill once it carries a count.
    lead: {
      minWidth: row,
      height: row,
      borderRadius: row / 2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      flexShrink: 0
    },
    leadCounted: { paddingLeft: 4, paddingRight: 4 },
    leadBadge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    leadBadgeText: {
      color: theme.pillButtonText,
      fontSize: 12.5,
      fontWeight: '700',
      lineHeight: 16,
      includeFontPadding: false,
      fontVariant: ['tabular-nums']
    },
    botPill: {
      height: row,
      flexShrink: 1,
      minWidth: 0,
      borderRadius: row / 2,
      paddingLeft: 3,
      paddingRight: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9
    },
    botPillText: { flexShrink: 1, minWidth: 0 },
    botPillName: { fontSize: 16, fontWeight: '600', color: theme.ink, letterSpacing: -0.1 },
    demo: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: theme.ink3 },
    botPillThread: { fontSize: 11, color: theme.ink3, marginTop: -1 }
  })
}
