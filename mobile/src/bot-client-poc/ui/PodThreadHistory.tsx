import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podRelativeTime } from '../core/pod-bot-list'
import {
  podFilteredThreads,
  podThreadNeeds,
  podThreadIsRun,
  podThreadTitle,
  type PodThreadFilter
} from '../core/pod-thread-switch'
import { CheckIcon, CloseIcon, SearchIcon } from './PodIcons'
import { ComposeIcon, HomeIcon, ChatIcon, PulseIcon } from './PodMenuIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { usePodTheme } from './pod-theme'
import { usePodThreads } from './use-pod-chat-data'
import { usePodThreadCounts } from './use-pod-needs-you'

const FILTERS: Record<PodThreadFilter, string> = {
  all: 'すべて',
  conversation: '会話',
  run: '定期実行',
  needs: '要確認'
}

function ThreadRow({
  thread,
  needs,
  current,
  now,
  onPick
}: {
  thread: PodThread
  needs: number
  current: boolean
  now: number
  onPick: (chatId: string) => void
}) {
  const theme = usePodTheme()
  const Icon = thread.home ? HomeIcon : podThreadIsRun(thread) ? PulseIcon : ChatIcon
  const title = podThreadTitle(thread)
  const time = podRelativeTime(thread.lastActiveAt, now)
  const running = thread.live === 'replying'
  return (
    <Pressable
      testID={`pod-thread-${thread.chatId}`}
      accessibilityRole="radio"
      aria-checked={current}
      accessibilityState={{ checked: current }}
      onPress={() => onPick(thread.chatId)}
      style={({ pressed }) => [
        styles.row,
        (pressed || current) && { backgroundColor: theme.surfaceSoft }
      ]}
    >
      <View
        style={[styles.icon, { backgroundColor: current ? theme.surfaceHover : theme.surfaceSoft }]}
      >
        <Icon size={17} color={theme.ink2} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>
        {thread.preview ? (
          <Text numberOfLines={1} style={[styles.detail, { color: theme.ink3 }]}>
            {thread.preview}
          </Text>
        ) : null}
        <View style={styles.meta}>
          {current ? (
            <View style={styles.mark}>
              <CheckIcon size={12} color={theme.ink} />
              <Text style={[styles.small, { color: theme.ink }]}>表示中</Text>
            </View>
          ) : null}
          {needs > 0 ? (
            <Text
              style={[
                styles.badge,
                { color: theme.statusAccent, backgroundColor: theme.accentSoft }
              ]}
            >
              要確認 {needs}
            </Text>
          ) : null}
          {running ? (
            <View style={styles.mark}>
              <View style={[styles.dot, { backgroundColor: theme.online }]} />
              <Text style={[styles.small, { color: theme.ink2 }]}>実行中</Text>
            </View>
          ) : null}
          {time ? <Text style={[styles.small, { color: theme.ink3 }]}>{time}</Text> : null}
        </View>
      </View>
    </Pressable>
  )
}

export function PodThreadHistory(props: {
  facade: PodChatFacade
  bot: PodBot
  chatId: string | null
  now: number
  origin: PodFocusTarget
  topInset: number
  bottomInset: number
  creatingThread: boolean
  onClose: () => void
  onPickThread: (id: string) => void
  onNewThread: () => void
}) {
  const theme = usePodTheme()
  const { threads, loaded, failed, reload } = usePodThreads(props.facade, props.bot.id)
  const { counts, reload: readCounts } = usePodThreadCounts(
    props.facade,
    props.bot.id,
    props.bot.itemStaleDays ?? null
  )
  useEffect(() => {
    readCounts()
  }, [readCounts])
  const [choice, setChoice] = useState<PodThreadFilter>('all')
  const [query, setQuery] = useState('')
  const tabs: PodThreadFilter[] = ['all', 'conversation']
  if (threads.some(podThreadIsRun)) {
    tabs.push('run')
  }
  if (threads.some((thread) => podThreadNeeds(thread, counts) > 0)) {
    tabs.push('needs')
  }
  const filter = tabs.includes(choice) ? choice : 'all'
  const matches = podFilteredThreads(threads, counts, filter, query)
  const toolbar =
    threads.length > 1 ? (
      <View style={styles.toolbar}>
        {threads.length >= 4 || query ? (
          <View style={[styles.search, { backgroundColor: theme.surfaceSoft }]}>
            <SearchIcon size={15} color={theme.ink3} />
            <TextInput
              testID="pod-thread-search"
              accessibilityLabel="チャットを検索"
              placeholder="タイトル・プレビューで検索"
              placeholderTextColor={theme.ink3}
              value={query}
              onChangeText={setQuery}
              style={[styles.input, { color: theme.ink }]}
            />
            {query ? (
              <Pressable
                testID="pod-thread-clear"
                accessibilityRole="button"
                accessibilityLabel="検索をクリア"
                hitSlop={6}
                onPress={() => setQuery('')}
                style={styles.clear}
              >
                <CloseIcon size={13} color={theme.ink2} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View accessibilityRole="tablist" style={styles.tabs}>
          {tabs.map((tab) => (
            <Pressable
              key={tab}
              testID={`pod-thread-filter-${tab}`}
              accessibilityRole="tab"
              aria-selected={tab === filter}
              accessibilityState={{ selected: tab === filter }}
              onPress={() => setChoice(tab)}
              style={[
                styles.tab,
                { backgroundColor: tab === filter ? theme.pillButton : theme.surfaceSoft }
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: tab === filter ? theme.pillButtonText : theme.ink2 }
                ]}
              >
                {FILTERS[tab]}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    ) : null
  return (
    <PodSheet
      title={`${props.bot.name} のチャット`}
      testID="pod-sheet-threads"
      origin={props.origin}
      topInset={props.topInset}
      bottomInset={props.bottomInset}
      onClose={props.onClose}
      toolbar={toolbar}
      footer={
        <PodSheetRow
          icon={(color) => <ComposeIcon color={color} size={18} />}
          label="新しいチャット"
          disabled={props.creatingThread}
          testID="pod-thread-new"
          onPress={props.onNewThread}
        />
      }
    >
      {failed ? (
        <PodSheetRow
          label="チャットを再読み込み"
          detail="一覧を取得できませんでした"
          onPress={reload}
        />
      ) : null}
      {matches.map((thread) => (
        <ThreadRow
          key={thread.chatId}
          thread={thread}
          needs={podThreadNeeds(thread, counts)}
          current={thread.chatId === props.chatId}
          now={props.now}
          onPick={props.onPickThread}
        />
      ))}
      {!matches.length && !failed ? (
        <Text style={[styles.empty, { color: theme.ink3 }]}>
          {loaded ? '一致するチャットはありません' : '読み込み中…'}
        </Text>
      ) : null}
    </PodSheet>
  )
}
const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14
  },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 13 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  small: { fontSize: 11.5 },
  badge: { fontWeight: '600', fontSize: 11.5, borderRadius: 6, paddingHorizontal: 5 },
  mark: { flexDirection: 'row', gap: 3, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  toolbar: { gap: 6, paddingBottom: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    minHeight: 36
  },
  input: { flex: 1, minWidth: 0, fontSize: 14, paddingVertical: 5 },
  clear: { padding: 6 },
  tabs: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  tab: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 15,
    paddingHorizontal: 10
  },
  tabText: { fontSize: 12, fontWeight: '600' },
  empty: { textAlign: 'center', padding: 18, fontSize: 14 }
})
