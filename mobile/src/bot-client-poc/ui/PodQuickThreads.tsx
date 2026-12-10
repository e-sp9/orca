import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent
} from 'react-native'
import type { PodThread } from '../core/pod-chat-model'
import {
  podQuickThreads,
  podQuickTitle,
  podThreadNeeds,
  podThreadTitle,
  type PodThreadCounts
} from '../core/pod-thread-switch'
import { ChatIcon, HomeIcon } from './PodMenuIcons'
import { PodFade, podFadeStops } from './PodFade'
import { ChevronDownIcon, PlusIcon } from './PodIcons'
import { usePodTheme, POD_MIN_TAP_TARGET } from './pod-theme'

export const POD_QUICK_HEIGHT = POD_MIN_TAP_TARGET
const EDGE_FADE = 20
const RIGHT_STOPS = podFadeStops(0, EDGE_FADE)

export function PodQuickThreads(props: {
  compact: boolean
  top: number
  threads: readonly PodThread[]
  chatCount: number
  current: string | null
  counts: PodThreadCounts
  creating: boolean
  onPick: (thread: PodThread) => void
  onAll: (event: GestureResponderEvent) => void
  onNew: () => void
}) {
  const theme = usePodTheme()
  const { threads, current, counts } = props
  const waiting = threads.some(
    (thread) => thread.chatId !== current && podThreadNeeds(thread, counts) > 0
  )
  return (
    <View testID="pod-quick-threads" style={[styles.bar, { top: props.top }]}>
      <View style={styles.scroller}>
        <ScrollView
          accessibilityRole="tablist"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pills}
          keyboardShouldPersistTaps="handled"
        >
          {podQuickThreads(threads, current, counts).map((thread) => {
            const selected = thread.chatId === current
            const needs = podThreadNeeds(thread, counts)
            const label = podThreadTitle(thread)
            const status = needs ? `要確認 ${needs} 件` : thread.live === 'replying' ? '実行中' : ''
            return (
              <Pressable
                key={thread.chatId}
                testID={`pod-quick-${thread.chatId}`}
                accessibilityRole="tab"
                aria-selected={selected}
                accessibilityState={{ selected }}
                accessibilityLabel={[label, status].filter(Boolean).join('、')}
                onPress={() => props.onPick(thread)}
                style={styles.target}
              >
                <View
                  style={[
                    styles.pill,
                    { backgroundColor: selected ? theme.pillButton : theme.surfaceSoft }
                  ]}
                >
                  {thread.home && props.compact ? (
                    <HomeIcon size={16} color={selected ? theme.pillButtonText : theme.ink2} />
                  ) : (
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.label,
                        { color: selected ? theme.pillButtonText : theme.ink2 }
                      ]}
                    >
                      {podQuickTitle(thread)}
                    </Text>
                  )}
                  {status ? (
                    <View
                      style={[styles.dot, { backgroundColor: needs ? theme.accent : theme.online }]}
                    />
                  ) : null}
                </View>
              </Pressable>
            )
          })}
        </ScrollView>
        <PodFade id="pod-fade-quick-right" color={theme.bg} edge="right" stops={RIGHT_STOPS} />
      </View>
      <Pressable
        testID="pod-quick-all"
        accessibilityRole="button"
        accessibilityLabel={`すべてのチャット（${props.chatCount} 件）${waiting ? '、別のチャットに要確認あり' : ''}`}
        onPress={props.onAll}
        style={styles.target}
      >
        <View
          style={[
            styles.pill,
            { backgroundColor: theme.floating, borderColor: theme.borderStrong, borderWidth: 1 }
          ]}
        >
          {waiting ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
          {props.compact ? <ChatIcon size={15} color={theme.ink2} /> : null}
          <Text style={[styles.label, { color: theme.ink }]}>
            {props.compact ? props.chatCount : `すべて (${props.chatCount})`}
          </Text>
          <ChevronDownIcon size={12} color={theme.ink2} />
        </View>
      </Pressable>
      <Pressable
        testID="pod-quick-new"
        accessibilityRole="button"
        accessibilityLabel="新しいチャット"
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
    left: 12,
    right: 8,
    height: POD_QUICK_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  scroller: { flex: 1, minWidth: 0 },
  pills: { gap: 5, alignItems: 'center', paddingRight: EDGE_FADE },
  target: { height: POD_QUICK_HEIGHT, justifyContent: 'center' },
  pill: {
    borderRadius: 18,
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9
  },
  label: { fontSize: 12, fontWeight: '600', maxWidth: 140, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  add: {
    width: POD_MIN_TAP_TARGET,
    height: POD_QUICK_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center'
  }
})
