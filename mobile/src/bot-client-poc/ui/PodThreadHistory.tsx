// A bot's chats in one sheet. It opens on the chats open now (Home, desktop tabs, what replies or
// waits, what this phone opened); finished runs, mail chats whose tab closed and ended chats wait
// under 過去の履歴, and a search looks through both. Each chat but Home has its tidy-up sheet on a
// long press and on its ⋯; the history can be hidden in one sweep and brought back from 非表示.
import { needsJa } from '../locales/pod-needs-ja'
import { podNeedsElsewhere } from '../core/pod-needs-elsewhere'
import { threadsJa } from '../locales/pod-threads-ja'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread, PodNeedsYouRow } from '../core/pod-chat-model'
import {
  podBulkHideCandidates,
  podThreadIsTerminalRun,
  podThreadShelves,
  type PodThreadMarks,
  type PodThreadShelf
} from '../core/pod-thread-shelves'
import {
  podFilteredThreads,
  podQuickThreads,
  podThreadNeeds,
  podThreadIsRun,
  type PodThreadCounts,
  type PodThreadFilter
} from '../core/pod-thread-switch'
import { CloseIcon, SearchIcon } from './PodIcons'
import { ComposeIcon } from './PodMenuIcons'
import { podFocus, type PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { SweepIcon } from './PodThreadIcons'
import { PodThreadRow, podThreadRowBadge } from './PodThreadRow'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { usePodThreads, type PodThreadChanges } from './use-pod-thread-list'
import { usePodThreadCounts } from './use-pod-needs-you'

const FILTERS: Record<PodThreadFilter, string> = {
  open: '開いている',
  past: '過去の履歴',
  run: '定期実行',
  needs: 'Needs you',
  hidden: '非表示'
}

export type PodThreadHistoryData = {
  threads: readonly PodThread[]
  rows: PodNeedsYouRow[] | null
  counts: PodThreadCounts
  countsReady: boolean
  loaded: boolean
  failed: boolean
  reload: () => void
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
  /** This phone's hidden and kept chats of this bot. */
  marks: PodThreadMarks
  changes: PodThreadChanges
  readThreads?: PodChatFacade['listThreads']
  onClose: () => void
  onElsewhere: (botId: string) => void
  sharedThreads?: PodThreadHistoryData
  onPickThread: (thread: PodThread, shelf: PodThreadShelf) => void
  onNewThread: () => void
  onThreadActions: (
    thread: PodThread,
    shelf: PodThreadShelf,
    origin: PodFocusTarget,
    counts: PodThreadCounts
  ) => void
  onHideMany: (threads: readonly PodThread[]) => void
}) {
  const theme = usePodTheme()
  const readBotId = props.sharedThreads ? null : props.bot.id
  const threadRead = usePodThreads(props.facade, readBotId, props.changes, props.readThreads)
  const {
    rows: readRows,
    counts: readCounts,
    countsReady: readCountsReady,
    reload: reloadCounts
  } = usePodThreadCounts(props.facade, readBotId, props.bot.itemStaleDays ?? null)
  useEffect(() => {
    reloadCounts()
  }, [reloadCounts])
  const { threads, rows, counts, countsReady, loaded, failed, reload } = props.sharedThreads ?? {
    ...threadRead,
    rows: readRows,
    counts: readCounts,
    countsReady: readCountsReady
  }
  const shelves = podThreadShelves(threads, counts, props.marks)
  const current = threads.find((t) => t.chatId === props.chatId) ?? null
  const missing = podNeedsElsewhere({
    rows: rows ?? [],
    shelves,
    tabs: podQuickThreads(shelves.open, current, counts),
    currentItemsChatId: current?.itemsChatId ?? null,
    gone: props.changes.gone,
    threadsRead: loaded && !failed
  })
  const showLink = missing.entries.some(
    (e) => e.where === 'deleted' || e.where === 'unlisted' || e.where === 'terminal'
  )
  const [choice, setChoice] = useState<PodThreadFilter>('open')
  const [query, setQuery] = useState('')
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null)
  const clearSearch = () => {
    setQuery('')
    if (Platform.OS === 'web') {
      podFocus(searchInput.current)
    }
  }
  const tabs: PodThreadFilter[] = ['open']
  if (shelves.past.length > 0) {
    tabs.push('past')
  }
  const listed = [...shelves.open, ...shelves.past]
  if (listed.some(podThreadIsRun)) {
    tabs.push('run')
  }
  if (
    showLink ||
    [...listed, ...shelves.hidden].some((thread) => podThreadNeeds(thread, counts) > 0)
  ) {
    tabs.push('needs')
  }
  if (shelves.hidden.length > 0) {
    tabs.push('hidden')
  }
  const filter = tabs.includes(choice) ? choice : 'open'
  if (filter !== choice) {
    setChoice(filter)
  }
  const tabCount: Partial<Record<PodThreadFilter, number>> = {
    open: shelves.open.length,
    past: shelves.past.length,
    hidden: shelves.hidden.length
  }
  const showSearch = threads.length >= 4 || query.length > 0
  const matches = podFilteredThreads(shelves, counts, filter, query)
  // A sweep waits for a good read of the chats: one that failed may not show a worker still out.
  const sweep =
    filter === 'past' && !query && loaded && !failed
      ? podBulkHideCandidates(shelves.past, countsReady ? counts : null, props.chatId)
      : []
  const toolbar =
    tabs.length > 1 || showSearch ? (
      <View style={styles.toolbar}>
        {showSearch ? (
          <View style={[styles.search, { backgroundColor: theme.surfaceSoft }]}>
            <SearchIcon size={15} color={theme.ink3} />
            <TextInput
              ref={searchInput}
              testID="pod-thread-search"
              accessibilityLabel={threadsJa.search}
              placeholder={threadsJa.search}
              placeholderTextColor={theme.ink3}
              value={query}
              onChangeText={setQuery}
              style={[styles.input, { color: theme.ink }]}
            />
            {query ? (
              <Pressable
                testID="pod-thread-clear"
                accessibilityRole="button"
                accessibilityLabel={threadsJa.clearSearch}
                onPress={clearSearch}
                style={styles.clear}
              >
                <CloseIcon size={13} color={theme.ink2} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {tabs.length > 1 ? (
          <View accessibilityRole="tablist" style={styles.tabs}>
            {tabs.map((tab) => (
              <Pressable
                key={tab}
                testID={`pod-thread-filter-${tab}`}
                accessibilityRole="tab"
                aria-selected={tab === filter}
                accessibilityState={{ selected: tab === filter }}
                onPress={() => setChoice(tab)}
                style={styles.tabTarget}
              >
                <View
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
                    {tabCount[tab] === undefined
                      ? FILTERS[tab]
                      : `${FILTERS[tab]} (${tabCount[tab]})`}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    ) : null
  const empty = query
    ? '一致するチャットはありません'
    : filter === 'past'
      ? '過去の履歴はありません'
      : filter === 'hidden'
        ? '非表示のチャットはありません'
        : '一致するチャットはありません'
  return (
    <PodSheet
      title={threadsJa.chats(props.bot.name)}
      testID="pod-sheet-threads"
      origin={props.origin}
      topInset={props.topInset}
      bottomInset={props.bottomInset}
      onClose={props.onClose}
      toolbar={toolbar}
      fixedHeight={showSearch}
      footer={
        <PodSheetRow
          icon={(color) => <ComposeIcon color={color} size={18} />}
          label={threadsJa.newChat}
          disabled={props.creatingThread}
          testID="pod-thread-new"
          onPress={props.onNewThread}
        />
      }
    >
      {failed ? (
        <PodSheetRow
          label={threadsJa.reload}
          detail="一覧を取得できませんでした"
          onPress={reload}
        />
      ) : null}
      {sweep.length > 0 ? (
        <PodSheetRow
          testID="pod-thread-sweep"
          icon={(color) => <SweepIcon color={color} size={18} />}
          label={threadsJa.hideCount(sweep.length)}
          multiline
          detail="この端末だけで隠します。非表示からいつでも戻せます"
          onPress={() => props.onHideMany(sweep)}
        />
      ) : null}
      {filter === 'hidden' && !query ? (
        <Text style={[styles.note, { color: theme.ink3 }]}>{threadsJa.hiddenHint}</Text>
      ) : null}
      {filter === 'needs' && showLink ? (
        <PodSheetRow
          testID="pod-history-elsewhere"
          label={needsJa.history(missing.count)}
          onPress={() => props.onElsewhere(props.bot.id)}
        />
      ) : null}
      {matches.map(({ thread, shelf }) => (
        <PodThreadRow
          key={thread.chatId}
          thread={thread}
          shelf={shelf}
          badge={podThreadRowBadge(thread, shelf, filter)}
          needs={podThreadNeeds(thread, counts)}
          current={thread.chatId === props.chatId}
          now={props.now}
          onPick={(picked, from, origin) =>
            // A terminal run has no conversation to open: its sheet says where it opens.
            podThreadIsTerminalRun(picked)
              ? props.onThreadActions(picked, from, origin, counts)
              : props.onPickThread(picked, from)
          }
          onActions={
            thread.home ? null : (origin) => props.onThreadActions(thread, shelf, origin, counts)
          }
        />
      ))}
      {!matches.length && !failed && !(filter === 'needs' && showLink) ? (
        <Text style={[styles.empty, { color: theme.ink3 }]}>
          {loaded ? empty : threadsJa.loading}
        </Text>
      ) : null}
    </PodSheet>
  )
}
const styles = StyleSheet.create({
  toolbar: { gap: 6, paddingBottom: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 10,
    borderRadius: 12,
    minHeight: POD_MIN_TAP_TARGET
  },
  input: { flex: 1, minWidth: 0, fontSize: 14, paddingVertical: 5 },
  clear: {
    width: POD_MIN_TAP_TARGET,
    height: POD_MIN_TAP_TARGET,
    alignItems: 'center',
    justifyContent: 'center'
  },
  tabs: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  tabTarget: {
    minHeight: POD_MIN_TAP_TARGET,
    minWidth: POD_MIN_TAP_TARGET,
    justifyContent: 'center'
  },
  tab: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 15,
    paddingHorizontal: 10
  },
  tabText: { fontSize: 12, fontWeight: '600' },
  note: { fontSize: 12.5, paddingHorizontal: 10, paddingBottom: 6 },
  empty: { textAlign: 'center', padding: 18, fontSize: 14 }
})
