import type { GestureResponderEvent } from 'react-native'
// The talk list: the host and ＋ as two floating circles at the top (PodTalkListTop), the pinned
// bots large, a compact list, and search at the bottom beside a quick switch to what waits on you
// (PodTalkListDock). No title bar, no bottom tab bar: the canvas on a phone, a sidebar tone beside
// an open chat. Tapping search opens the search screen: filter chips across the top and every bot
// in one list. Pull down to read the list again; a failed read shows PodBotsFailure's card, or its
// slim row above a list it couldn't refresh.
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph, PodHostLink } from '../core/pod-chat-model'
import type { PodReadFailure } from '../core/pod-read-recovery'
import {
  podListedBots,
  podNeedsYouTotal,
  podRelativeTime,
  podWorkingTotal,
  type PodListFilter
} from '../core/pod-bot-list'
import { PodBotGlyph } from './PodBotGlyph'
import { PodBotsFailure, PodBotsStaleRow } from './PodBotsFailure'
import { PodFade, podFadeStops } from './PodFade'
import { PodTalkListDock } from './PodTalkListDock'
import { PodTalkListFilters, PodTalkListTop } from './PodTalkListTop'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

export type PodTalkListProps = {
  /** Beside an open chat (two panes): the list takes the sidebar's tone. */
  wide: boolean
  bottomInset: number
  bots: PodBot[]
  glyphOf: (bot: PodBot) => PodGlyph
  pinned: PodBot[]
  /** The bots the person pinned (the pinned row may also hold recent ones): these wear the star. */
  pinnedIds: readonly string[]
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
  onOpenSearch: () => void
  onCloseSearch: () => void
  onNewThread: () => void
  onOpenHost: (event: GestureResponderEvent) => void
  creatingThread: boolean
  onRefresh: () => void
  onRetry: () => void
}

const EMPTY_NOTICE: Record<PodListFilter, string> = {
  all: '該当する Bot はありません',
  'needs-you': '要確認の項目はありません',
  working: '実行中の Bot はありません'
}

/** The pinned glyphs: one bot stands large in the middle, three share the row. */
function pinnedGlyphSize(count: number, wide: boolean): number {
  if (count <= 1) {
    return wide ? 84 : 92
  }
  if (count === 2) {
    return wide ? 74 : 80
  }
  return wide ? 68 : 72
}

function botAccessibility(bot: PodBot, pinned: boolean, toggle: () => void) {
  const state = [
    pinned ? 'ピン留め済み' : 'ピン留めなし',
    bot.working === null ? '実行状況を取得できません' : bot.working ? '実行中' : '実行していません'
  ]
  if (bot.needsYou > 0) {
    state.push(`要確認 ${bot.needsYou} 件`)
  }
  return {
    accessibilityLabel: `${bot.name}（${state.join('、')}）`,
    accessibilityActions: [
      { name: 'togglePin', label: pinned ? 'ピン留めを外す' : 'ピン留めする' }
    ],
    onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'togglePin') {
        toggle()
      }
    },
    onLongPress: toggle
  }
}

export function PodTalkList(props: PodTalkListProps) {
  const theme = usePodTheme()
  const canvas = props.wide ? theme.sidebar : theme.bg
  const styles = useMemo(() => createStyles(theme, canvas), [theme, canvas])
  const [dockHeight, setDockHeight] = useState(POD_TOUCH + 26)
  const workingIncomplete =
    props.bots.some((bot) => bot.working === null) ||
    props.error !== null ||
    (props.loading && props.bots.length === 0)
  const needsTotal = podNeedsYouTotal(props.bots)
  const listed = podListedBots(props.bots, {
    filter: props.filter,
    query: props.query,
    pinned: props.pinned,
    flat: props.searchOpen
  })
  const showPinned = !props.searchOpen && props.filter === 'all' && props.query.trim().length === 0
  const needsActive = props.filter === 'needs-you'
  // With no bots to show, a failure replaces the list; over a list, a slim row says it is stale.
  const failedEmpty = props.error !== null && props.bots.length === 0
  const failedStale = props.error !== null && props.bots.length > 0
  const fadeStops = useMemo(() => podFadeStops(dockHeight - 22, 40), [dockHeight])

  return (
    <View style={styles.pane} testID="pod-talk-list">
      {props.searchOpen ? (
        <PodTalkListFilters
          filter={props.filter}
          needsTotal={needsTotal}
          workingTotal={podWorkingTotal(props.bots)}
          workingIncomplete={workingIncomplete}
          onFilter={props.onFilter}
        />
      ) : (
        <PodTalkListTop
          wide={props.wide}
          canvas={canvas}
          host={props.host}
          onOpenHost={props.onOpenHost}
          onNewThread={props.onNewThread}
          creatingThread={props.creatingThread}
        />
      )}

      <ScrollView
        testID="pod-talk-scroll"
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: dockHeight + 12 }}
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
                  {...botAccessibility(bot, props.pinnedIds.includes(bot.id), () =>
                    props.onTogglePin(bot.id)
                  )}
                  onPress={() => props.onSelectBot(bot.id)}
                  style={({ pressed }) => [
                    styles.pinnedItem,
                    (selected || pressed) && styles.pinnedSelected
                  ]}
                >
                  <PodBotGlyph
                    glyph={props.glyphOf(bot)}
                    size={pinnedGlyphSize(props.pinned.length, props.wide)}
                    starred={props.pinnedIds.includes(bot.id)}
                    working={bot.working === true}
                    ringColor={selected ? theme.surfaceHover : canvas}
                  />
                  <View style={styles.pinnedLabel}>
                    <Text
                      numberOfLines={1}
                      style={[styles.pinnedName, selected && styles.pinnedNameSelected]}
                    >
                      {bot.name}
                    </Text>
                    {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
                  </View>
                </Pressable>
              )
            })}
          </View>
        ) : null}

        {!props.searchOpen && needsActive ? (
          <Text style={styles.sectionLabel} accessibilityRole="header">
            要確認 {needsTotal} 件
          </Text>
        ) : null}

        {failedEmpty && props.error ? (
          <PodBotsFailure failure={props.error} onRetry={props.onRetry} />
        ) : null}
        {props.loading && props.bots.length === 0 && !failedEmpty ? (
          <Text style={styles.notice}>読み込み中…</Text>
        ) : null}
        {!props.loading && !failedEmpty && listed.length === 0 ? (
          <Text style={styles.notice}>
            {props.filter === 'working' && workingIncomplete
              ? '実行状況を取得できなかった Bot があります'
              : EMPTY_NOTICE[props.filter]}
          </Text>
        ) : null}

        {listed.map((bot) => {
          const selected = bot.id === props.selectedBotId
          return (
            <Pressable
              key={bot.id}
              testID={`pod-bot-row-${bot.id}`}
              accessibilityRole="button"
              {...botAccessibility(bot, props.pinnedIds.includes(bot.id), () =>
                props.onTogglePin(bot.id)
              )}
              onPress={() => props.onSelectBot(bot.id)}
              style={({ pressed }) => [styles.row, (selected || pressed) && styles.rowSelected]}
            >
              <PodBotGlyph
                glyph={props.glyphOf(bot)}
                size={props.wide ? 42 : 48}
                working={bot.working === true}
                ringColor={selected ? theme.surfaceHover : canvas}
              />
              <View style={styles.rowBody}>
                <View style={styles.rowLine}>
                  <Text numberOfLines={1} style={styles.rowName}>
                    {bot.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.rowTime}>
                    {podRelativeTime(bot.lastActiveAt, props.now)}
                  </Text>
                </View>
                <View style={styles.rowLine}>
                  <Text numberOfLines={1} style={styles.rowPreview}>
                    {bot.preview ?? (bot.paused ? '一時停止中' : ' ')}
                  </Text>
                  {bot.needsYou > 0 ? <View style={styles.needsDot} /> : null}
                </View>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>

      <PodFade
        id={props.wide ? 'pod-fade-sidebar' : 'pod-fade-list'}
        color={canvas}
        edge="bottom"
        stops={fadeStops}
      />
      <PodTalkListDock
        bottomInset={props.bottomInset}
        searchOpen={props.searchOpen}
        query={props.query}
        needsTotal={needsTotal}
        needsActive={needsActive}
        onToggleNeeds={() => props.onFilter(needsActive ? 'all' : 'needs-you')}
        onQuery={props.onQuery}
        onOpenSearch={props.onOpenSearch}
        onCloseSearch={props.onCloseSearch}
        onHeight={setDockHeight}
      />
    </View>
  )
}

function createStyles(theme: PodTheme, canvas: string) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: canvas },
    scroll: { flex: 1 },
    pinnedGrid: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingTop: 12,
      paddingBottom: 14
    },
    pinnedItem: {
      flex: 1,
      minWidth: 0,
      maxWidth: 190,
      alignItems: 'center',
      gap: 10,
      paddingTop: 12,
      paddingBottom: 10,
      paddingHorizontal: 4,
      borderRadius: 22
    },
    pinnedSelected: { backgroundColor: theme.surfaceHover },
    pinnedLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      maxWidth: '100%'
    },
    pinnedName: { flexShrink: 1, fontSize: 13, fontWeight: '400', color: theme.ink2 },
    pinnedNameSelected: { color: theme.ink, fontWeight: '500' },
    // What waits on you: one small quiet dot, never a number.
    needsDot: {
      flexShrink: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.accent
    },
    sectionLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.ink2,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 6
    },
    notice: { color: theme.ink3, fontSize: 13.5, paddingHorizontal: 20, paddingVertical: 12 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 72,
      marginHorizontal: 6,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 18
    },
    rowSelected: { backgroundColor: theme.surfaceHover },
    rowBody: { flex: 1, minWidth: 0, gap: 3 },
    rowLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10
    },
    rowName: { flex: 1, fontSize: 16, fontWeight: '500', color: theme.ink, letterSpacing: -0.1 },
    rowTime: { flexShrink: 0, fontSize: 12, color: theme.ink3, fontVariant: ['tabular-nums'] },
    rowPreview: { flex: 1, fontSize: 14, lineHeight: 20, color: theme.ink3 }
  })
}
