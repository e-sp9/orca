// The chat's floating header: a lead pill (back on a phone, the list's show / hide beside a chat)
// that also carries what waits on you elsewhere as "‹ 2", the bot pill (glyph and name; a tap
// opens its profile), the DEMO tag on the in-memory host, and the … button that drops the chat's menu.
import { useMemo } from 'react'
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph, PodThread } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { PodDemoTag } from './PodDemoTag'
import { BackIcon, MoreIcon, SidebarIcon } from './PodIcons'
import { POD_TOUCH, podFloatShadow, usePodTheme, type PodTheme } from './pod-theme'

export const POD_CHAT_HEADER_ROW = POD_TOUCH

export function PodChatHeader(props: {
  compact: boolean
  top: number
  bot: PodBot
  glyph: PodGlyph
  thread: PodThread | null
  /** Beside the list (two panes): the lead pill shows or hides the list instead of going back. */
  sidebar: { open: boolean; onToggle: () => void } | null
  /** What waits on the person outside this chat. */
  needsElsewhere: number
  demo: boolean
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
          accessibilityLabel={count > 0 ? `${label}（ほかに要確認 ${count} 件）` : label}
          accessibilityState={sidebar ? { expanded: sidebar.open } : undefined}
          onPress={sidebar ? sidebar.onToggle : props.onBack}
          style={[styles.lead, count > 0 && styles.leadCounted, podFloatShadow(theme)]}
        >
          {sidebar ? <SidebarIcon color={theme.ink} /> : <BackIcon color={theme.ink} />}
          {count > 0 ? (
            <View style={styles.leadBadge} testID="pod-needs-elsewhere">
              <Text allowFontScaling={false} style={styles.leadBadgeText}>
                {count > 99 ? '99+' : String(count)}
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          testID="pod-bot-pill"
          accessibilityRole="button"
          accessibilityLabel={`${props.bot.name} のプロフィール`}
          onPress={props.onOpenProfile}
          style={[styles.botPill, podFloatShadow(theme)]}
        >
          <PodBotGlyph glyph={props.glyph} size={28} ringColor={theme.floating} />
          <View style={styles.botPillText}>
            <Text numberOfLines={1} style={styles.botPillName}>
              {props.bot.name}
            </Text>
            {props.compact && props.demo ? (
              <Text allowFontScaling={false} style={styles.demo}>
                DEMO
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
        {props.demo && !props.compact ? <PodDemoTag floating /> : null}
        <Pressable
          testID="pod-chat-menu"
          accessibilityRole="button"
          accessibilityLabel="メニュー"
          accessibilityState={{ expanded: props.menuOpen }}
          onPress={props.onOpenMenu}
          style={[styles.circle, podFloatShadow(theme)]}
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
      left: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8
    },
    left: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    right: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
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
    leadCounted: { paddingLeft: 11, paddingRight: 10 },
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
      paddingLeft: 8,
      paddingRight: 16,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9
    },
    botPillText: { flexShrink: 1, minWidth: 0 },
    botPillName: { fontSize: 16, fontWeight: '500', color: theme.ink, letterSpacing: -0.1 },
    demo: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: theme.ink3 },
    botPillThread: { fontSize: 11, color: theme.ink3, marginTop: -1 }
  })
}
