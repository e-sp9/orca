// The talk list: the すべて / 要確認 filter beside search and ＋ as floating circles, three pinned bots
// large, a compact list, and the host this phone talks to at the bottom. No title bar, no bottom tab
// bar: white on a phone, a soft grey sidebar beside an open chat. Pull down to read the list again;
// a failed read shows PodBotsFailure's card, or its slim row above a list it couldn't refresh.
import { useMemo } from 'react'
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import type { PodBot, PodGlyph, PodHostLink } from '../core/pod-chat-model'
import { podPreviewLine } from '../core/pod-markdown-layout'
import type { PodReadFailure } from '../core/pod-read-recovery'
import {
  podListedBots,
  podNeedsYouTotal,
  podRelativeTime,
  type PodListFilter
} from '../core/pod-bot-list'
import { PodBotGlyph } from './PodBotGlyph'
import { PodBotsFailure, PodBotsStaleRow } from './PodBotsFailure'
import { PodDemoTag } from './PodDemoTag'
import { PlusIcon, SearchIcon } from './PodIcons'
import { POD_TOUCH, podFloatShadow, usePodTheme, type PodTheme } from './pod-theme'

export type PodTalkListProps = {
  /** Beside an open chat (two panes): the list takes the sidebar's grey. */
  wide: boolean
  bottomInset: number
  bots: PodBot[]
  glyphOf: (bot: PodBot) => PodGlyph
  pinned: PodBot[]
  selectedBotId: string | null
  filter: PodListFilter
  query: string
  searchOpen: boolean
  host: PodHostLink
  loading: boolean
  /** A pull to refresh is out. */
  refreshing: boolean
  /** The newest read failed after its repeats; `bots` are the last ones read. */
  error: PodReadFailure | null
  now: number
  onSelectBot: (botId: string) => void
  onTogglePin: (botId: string) => void
  onFilter: (filter: PodListFilter) => void
  onQuery: (query: string) => void
  onToggleSearch: () => void
  onNewThread: () => void
  onOpenHost: () => void
  onRefresh: () => void
  onRetry: () => void
}

const PATH_LABEL: Record<PodHostLink['path'], string> = {
  direct: 'Direct',
  relay: 'Relay',
  mock: 'Demo',
  unknown: '—'
}

export function PodTalkList(props: PodTalkListProps) {
  const theme = usePodTheme()
  const canvas = props.wide ? theme.sidebar : theme.bg
  const styles = useMemo(() => createStyles(theme, canvas), [theme, canvas])
  const needsTotal = podNeedsYouTotal(props.bots)
  const listed = podListedBots(props.bots, {
    filter: props.filter,
    query: props.query,
    pinned: props.pinned
  })
  const showPinned = props.filter === 'all' && props.query.trim().length === 0
  const hostDot =
    props.host.state === 'connected'
      ? theme.online
      : props.host.state === 'connecting'
        ? theme.accent
        : theme.ink3
  const needsActive = props.filter === 'needs-you'
  // With no bots to show, a failure replaces the list; over a list, a slim row says it is stale.
  const failedEmpty = props.error !== null && props.bots.length === 0
  const failedStale = props.error !== null && props.bots.length > 0

  return (
    <View style={styles.pane} testID="pod-talk-list">
      <View style={styles.top}>
        <View style={styles.filterRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: props.filter === 'all' }}
            hitSlop={6}
            onPress={() => props.onFilter('all')}
            style={[styles.chip, props.filter === 'all' && styles.chipActive]}
          >
            <Text style={[styles.chipText, props.filter === 'all' && styles.chipTextActive]}>
              すべて
            </Text>
          </Pressable>
          <Pressable
            testID="pod-filter-needs-you"
            accessibilityRole="button"
            accessibilityState={{ selected: needsActive }}
            accessibilityLabel={`要確認 ${needsTotal} 件`}
            hitSlop={6}
            onPress={() => props.onFilter('needs-you')}
            style={[styles.chip, needsActive && styles.chipActive]}
          >
            {needsTotal > 0 ? <View style={styles.chipDot} /> : null}
            <Text style={[styles.chipText, needsActive && styles.chipTextActive]}>
              要確認 {needsTotal}
            </Text>
          </Pressable>
        </View>
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="検索"
            onPress={props.onToggleSearch}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <SearchIcon color={theme.ink} size={18} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="新しいチャット"
            onPress={props.onNewThread}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <PlusIcon color={theme.ink} size={19} />
          </Pressable>
        </View>
      </View>

      {props.searchOpen ? (
        <View style={styles.searchWrap}>
          <TextInput
            autoFocus
            value={props.query}
            onChangeText={props.onQuery}
            placeholder="Bot や会話を検索"
            placeholderTextColor={theme.ink3}
            style={styles.search}
          />
        </View>
      ) : null}

      <ScrollView
        testID="pod-talk-scroll"
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={props.refreshing}
            onRefresh={props.onRefresh}
            tintColor={theme.ink3}
            colors={[theme.ink]}
            progressBackgroundColor={theme.floating}
          />
        }
      >
        {failedStale && props.error ? (
          <PodBotsStaleRow failure={props.error} onRetry={props.onRetry} />
        ) : null}

        {showPinned && props.pinned.length > 0 ? (
          <View style={styles.pinnedGrid}>
            {props.pinned.map((bot) => {
              const selected = bot.id === props.selectedBotId
              return (
                <Pressable
                  key={bot.id}
                  testID={`pod-pinned-${bot.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={
                    bot.needsYou > 0 ? `${bot.name}（要確認 ${bot.needsYou} 件）` : bot.name
                  }
                  onPress={() => props.onSelectBot(bot.id)}
                  onLongPress={() => props.onTogglePin(bot.id)}
                  style={({ pressed }) => [
                    styles.pinnedItem,
                    (selected || pressed) && styles.pinnedSelected
                  ]}
                >
                  <PodBotGlyph
                    glyph={props.glyphOf(bot)}
                    size={56}
                    badge={bot.needsYou}
                    working={bot.working}
                    ringColor={selected ? theme.surfaceHover : canvas}
                  />
                  <Text
                    numberOfLines={1}
                    style={[styles.pinnedName, selected && styles.pinnedNameSelected]}
                  >
                    {bot.name}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}

        {failedEmpty && props.error ? (
          <PodBotsFailure failure={props.error} onRetry={props.onRetry} />
        ) : null}
        {props.loading && props.bots.length === 0 && !failedEmpty ? (
          <Text style={styles.notice}>読み込み中…</Text>
        ) : null}
        {!props.loading && !failedEmpty && listed.length === 0 ? (
          <Text style={styles.notice}>
            {needsActive ? '要確認の項目はありません' : '該当する Bot はありません'}
          </Text>
        ) : null}

        {listed.map((bot) => {
          const selected = bot.id === props.selectedBotId
          return (
            <Pressable
              key={bot.id}
              testID={`pod-bot-row-${bot.id}`}
              accessibilityRole="button"
              accessibilityLabel={
                bot.needsYou > 0 ? `${bot.name}（要確認 ${bot.needsYou} 件）` : bot.name
              }
              onPress={() => props.onSelectBot(bot.id)}
              onLongPress={() => props.onTogglePin(bot.id)}
              style={({ pressed }) => [styles.row, (selected || pressed) && styles.rowSelected]}
            >
              <PodBotGlyph
                glyph={props.glyphOf(bot)}
                size={props.wide ? 40 : 44}
                working={bot.working}
                ringColor={selected ? theme.surfaceHover : canvas}
              />
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text numberOfLines={1} style={styles.rowName}>
                    {bot.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.rowTime}>
                    {podRelativeTime(bot.lastActiveAt, props.now)}
                  </Text>
                </View>
                <View style={styles.rowTop}>
                  <Text numberOfLines={1} style={styles.rowPreview}>
                    {podPreviewLine(bot.preview) ?? (bot.paused ? '一時停止中' : ' ')}
                  </Text>
                  {bot.needsYou > 0 ? (
                    <View style={styles.needsBadge}>
                      <Text style={styles.needsBadgeText}>{bot.needsYou}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>

      <Pressable
        testID="pod-host-row"
        accessibilityRole="button"
        accessibilityLabel={`接続先 ${props.host.name}`}
        onPress={props.onOpenHost}
        style={[styles.footer, { paddingBottom: 10 + props.bottomInset }]}
      >
        <View style={styles.hostChip}>
          <View style={[styles.hostDot, { backgroundColor: hostDot }]} />
          <Text numberOfLines={1} style={styles.hostLabel}>
            {props.host.name}
          </Text>
        </View>
        {props.host.path === 'mock' ? (
          <PodDemoTag />
        ) : (
          <View style={styles.hostMode}>
            <Text style={styles.hostModeText}>{PATH_LABEL[props.host.path]}</Text>
          </View>
        )}
      </Pressable>
    </View>
  )
}

function createStyles(theme: PodTheme, canvas: string) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: canvas },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingLeft: 16,
      paddingRight: 12,
      paddingTop: 8,
      paddingBottom: 6
    },
    topActions: { flexDirection: 'row', gap: 8 },
    circle: {
      width: POD_TOUCH,
      height: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    searchWrap: { paddingHorizontal: 14, paddingTop: 4, paddingBottom: 6 },
    search: {
      height: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      paddingHorizontal: 16,
      backgroundColor: theme.surfaceSoft,
      color: theme.ink,
      fontSize: 15
    },
    scroll: { flex: 1 },
    scrollContent: { paddingBottom: 12 },
    pinnedGrid: {
      flexDirection: 'row',
      gap: 6,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 10
    },
    pinnedItem: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
      gap: 7,
      paddingTop: 10,
      paddingBottom: 9,
      paddingHorizontal: 4,
      borderRadius: 18
    },
    pinnedSelected: { backgroundColor: theme.surfaceHover },
    pinnedName: { fontSize: 12, fontWeight: '500', color: theme.ink2, maxWidth: '100%' },
    pinnedNameSelected: { color: theme.ink, fontWeight: '600' },
    filterRow: { flexDirection: 'row', gap: 6, flexShrink: 1 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 32,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 16,
      paddingHorizontal: 12
    },
    chipActive: { backgroundColor: theme.pillButton, borderColor: theme.pillButton },
    chipText: { fontSize: 12.5, fontWeight: '500', color: theme.ink2 },
    chipTextActive: { color: theme.pillButtonText, fontWeight: '600' },
    chipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent },
    notice: { color: theme.ink3, fontSize: 13, paddingHorizontal: 20, paddingVertical: 10 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 64,
      marginHorizontal: 6,
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderRadius: 16
    },
    rowSelected: { backgroundColor: theme.surfaceHover },
    rowBody: { flex: 1, minWidth: 0, gap: 3 },
    rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    rowName: { flex: 1, fontSize: 15.5, fontWeight: '600', color: theme.ink, letterSpacing: -0.1 },
    rowTime: { flexShrink: 0, fontSize: 12, color: theme.ink3, fontVariant: ['tabular-nums'] },
    rowPreview: { flex: 1, fontSize: 13.5, color: theme.ink2 },
    needsBadge: {
      flexShrink: 0,
      minWidth: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accent,
      borderRadius: 10,
      paddingHorizontal: 6
    },
    needsBadgeText: { color: theme.onAccent, fontSize: 11, fontWeight: '700' },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minHeight: 52,
      borderTopWidth: StyleSheet.hairlineWidth * 2,
      borderTopColor: theme.border,
      paddingHorizontal: 16,
      paddingTop: 10,
      backgroundColor: canvas
    },
    hostChip: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
    hostDot: { width: 8, height: 8, borderRadius: 4 },
    hostLabel: { fontSize: 13, fontWeight: '500', color: theme.ink2, flexShrink: 1 },
    hostMode: {
      backgroundColor: theme.badgeBg,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2
    },
    hostModeText: { fontSize: 11, color: theme.ink2 }
  })
}
