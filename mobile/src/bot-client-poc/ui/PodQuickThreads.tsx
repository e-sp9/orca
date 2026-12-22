import { chatJa } from '../locales/pod-chat-ja'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { PodThread } from '../core/pod-chat-model'
import {
  podQuickThreads,
  podQuickTitle,
  podThreadNeeds,
  podThreadTitle,
  type PodThreadCounts
} from '../core/pod-thread-switch'
import { podThreadWorkers } from '../core/pod-workers'
import { HomeIcon } from './PodMenuIcons'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { podContextMenu } from './pod-context-menu'
import { PodFade, podFadeStops } from './PodFade'
import { PlusIcon } from './PodIcons'
import { podPressKeys } from './pod-press-keys'
import { usePodTheme, POD_MIN_TAP_TARGET } from './pod-theme'

export const POD_QUICK_HEIGHT = POD_MIN_TAP_TARGET
const PILL_HEIGHT = POD_QUICK_HEIGHT
const EDGE_FADE = 20
const EDGE_INSET = (POD_QUICK_HEIGHT - PILL_HEIGHT) / 2
const EDGE_STOPS = podFadeStops(0, EDGE_FADE)
const SCROLL_THRESHOLD = 2

export type PodQuickThreadsProps = {
  compact: boolean
  top: number
  /** The chats open now (podThreadShelves' `open`). */
  threads: readonly PodThread[]
  /** How many chats wait in the history (past, not hidden), for the history button's label. */
  pastCount: number
  /** The chat shown, which keeps its tab even when it was opened from the history. */
  current: PodThread | null
  counts: PodThreadCounts
  creating: boolean
  onPick: (thread: PodThread) => void
  /** A long press (a right click on the web) on a tab: its tidy-up sheet. */
  onActions: (thread: PodThread, origin: PodFocusTarget) => void

  onNew: () => void
}

export function PodQuickThreads(props: PodQuickThreadsProps) {
  const theme = usePodTheme()
  const [viewportWidth, setViewportWidth] = useState(0)
  const [contentWidth, setContentWidth] = useState(0)
  const [offsetX, setOffsetX] = useState(0)
  const maxOffset = contentWidth - viewportWidth
  const { threads, counts } = props
  const current = props.current?.chatId ?? null
  return (
    <View
      testID="pod-quick-threads"
      style={[
        styles.bar,
        {
          top: props.top,
          backgroundColor: theme.bg,
          borderBottomWidth: 1,
          borderColor: theme.border
        }
      ]}
    >
      <View style={styles.scroller}>
        <ScrollView
          accessibilityRole="tablist"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pills}
          keyboardShouldPersistTaps="handled"
          onLayout={({ nativeEvent }) => setViewportWidth(nativeEvent.layout.width)}
          onContentSizeChange={setContentWidth}
          onScroll={({ nativeEvent }) => setOffsetX(nativeEvent.contentOffset.x)}
          scrollEventThrottle={16}
        >
          {podQuickThreads(threads, props.current, counts).map((thread) => {
            const selected = thread.chatId === current
            const needs = podThreadNeeds(thread, counts)
            const label = podThreadTitle(thread)
            // Workers at work light the tab as a reply does; two or more add their count.
            const workers = podThreadWorkers(thread).active
            const status = [
              needs ? `Needs you ${needs} 件` : null,
              thread.live === 'replying' ? '実行中' : null,
              workers > 0 ? chatJa.activeWorkers(workers) : null
            ]
              .filter(Boolean)
              .join('、')
            const pick = () => props.onPick(thread)
            const actions = (origin: PodFocusTarget) => props.onActions(thread, origin)
            return (
              <Pressable
                key={thread.chatId}
                testID={`pod-quick-${thread.chatId}`}
                accessibilityRole="tab"
                aria-selected={selected}
                accessibilityState={{ selected }}
                accessibilityLabel={[label, status].filter(Boolean).join('、')}
                accessibilityHint={chatJa.holdToOrganize}
                accessibilityActions={[{ name: 'longpress', label: chatJa.organize }]}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === 'longpress') {
                    actions(null)
                  }
                }}
                onPress={pick}
                delayLongPress={380}
                onLongPress={(event) => actions(podPressOrigin(event))}
                {...podContextMenu(actions, true)}
                {...podPressKeys(pick, 'tab')}
                style={styles.target}
              >
                <View
                  style={[
                    styles.pill,
                    {
                      borderBottomWidth: 3,
                      borderBottomColor: selected ? theme.accent : 'transparent'
                    }
                  ]}
                >
                  {/* The mark leads, so a long title cut by the bar's edge never hides it. */}
                  {status ? (
                    <View
                      testID={workers > 0 ? `pod-quick-workers-${thread.chatId}` : undefined}
                      style={[styles.dot, { backgroundColor: needs ? theme.accent : theme.online }]}
                    />
                  ) : null}
                  {workers > 1 && !needs ? (
                    <Text style={[styles.count, { color: selected ? theme.accent : theme.ink2 }]}>
                      {workers}
                    </Text>
                  ) : null}
                  {thread.home && props.compact ? (
                    <HomeIcon size={16} color={selected ? theme.accent : theme.ink2} />
                  ) : (
                    <Text
                      numberOfLines={1}
                      style={[styles.label, { color: selected ? theme.accent : theme.ink2 }]}
                    >
                      {podQuickTitle(thread)}
                    </Text>
                  )}
                </View>
              </Pressable>
            )
          })}
        </ScrollView>
        {Math.min(offsetX, maxOffset) > SCROLL_THRESHOLD ? (
          <PodFade
            id="pod-fade-quick-left"
            color={theme.bg}
            edge="left"
            inset={EDGE_INSET}
            stops={EDGE_STOPS}
          />
        ) : null}
        {viewportWidth > 0 && maxOffset - Math.max(0, offsetX) > SCROLL_THRESHOLD ? (
          <PodFade
            id="pod-fade-quick-right"
            color={theme.bg}
            edge="right"
            inset={EDGE_INSET}
            stops={EDGE_STOPS}
          />
        ) : null}
      </View>
      <Pressable
        testID="pod-quick-new"
        accessibilityRole="button"
        accessibilityLabel={chatJa.newChat}
        disabled={props.creating}
        accessibilityState={{ disabled: props.creating }}
        onPress={props.onNew}
        style={[styles.add, { opacity: props.creating ? 0.45 : 1 }]}
      >
        <PlusIcon color={theme.ink} size={17} />
      </Pressable>
    </View>
  )
}
const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: POD_QUICK_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  scroller: { flex: 1, minWidth: 0 },
  pills: { paddingLeft: 8, gap: 5, alignItems: 'center', paddingRight: EDGE_FADE },
  target: { height: POD_QUICK_HEIGHT, justifyContent: 'center' },
  pill: {
    borderRadius: 0,
    minHeight: PILL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9
  },
  label: { fontSize: 13, fontWeight: '600', maxWidth: 140, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  count: {
    fontSize: 11,
    fontWeight: '700',
    marginLeft: -1,
    marginRight: 1,
    fontVariant: ['tabular-nums']
  },
  add: {
    width: POD_MIN_TAP_TARGET,
    height: POD_QUICK_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center'
  }
})
