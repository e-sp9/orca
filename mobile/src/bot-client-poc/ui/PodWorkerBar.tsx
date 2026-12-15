import { chatJa } from '../locales/pod-chat-ja'
import { Wave } from './PodVector'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import type { PodThread, PodThreadWorker } from '../core/pod-chat-model'
import {
  podThreadWorkers,
  podWorkerElapsed,
  podWorkerHeadline,
  podWorkerSpoken,
  podWorkerStateLabel,
  podWorkerTone,
  type PodThreadWorkers
} from '../core/pod-workers'
import { ChevronDownIcon } from './PodIcons'
import { ChevronUpIcon } from './PodMenuIcons'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

export type PodWorkerDock = {
  workers: PodThreadWorkers
  /** The chat has a worker out: the bar shows. */
  shown: boolean
  expanded: boolean
  toggle: () => void
  /** What the bar takes of the dock, its gap included; 0 while it is away. */
  height: number
  onHeight: (height: number) => void
  /** The open list's tallest; more rows scroll inside it. */
  listMax: number
}

/** The open chat's workers and the bar's own state; `covered` is what the keyboard and the top
 *  inset take, so an open list keeps to a third of what is left. */
export function usePodWorkerDock(thread: PodThread | null, covered: number): PodWorkerDock {
  const { height: windowHeight } = useWindowDimensions()
  const workers = useMemo(() => podThreadWorkers(thread), [thread])
  const [expanded, setExpanded] = useState(false)
  const [measured, setMeasured] = useState(0)
  const shown = workers.active > 0
  return {
    workers,
    shown,
    expanded,
    toggle: () => setExpanded((open) => !open),
    height: shown ? measured : 0,
    onHeight: setMeasured,
    listMax: Math.max(96, Math.min(260, (windowHeight - covered) / 3))
  }
}

export function PodWorkerBar(props: { dock: PodWorkerDock; now: number }) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { dock, now } = props
  const { workers, expanded } = dock
  const line = podWorkerHeadline(workers)
  if (!line) {
    return null
  }
  const tone = toneColor(theme, line.tone)
  // One worker says how long it has run; more keep the line for their count and the newest task.
  const lead = workers.lead
  const elapsed = workers.unsettled === 1 && lead ? podWorkerElapsed(lead.startedAt, now) : ''
  const Chevron = expanded ? ChevronUpIcon : ChevronDownIcon
  return (
    <View
      style={styles.column}
      onLayout={(event) => dock.onHeight(event.nativeEvent.layout.height)}
    >
      <View style={styles.card} testID="pod-worker-bar">
        <Pressable
          testID="pod-worker-bar-toggle"
          accessibilityRole="button"
          aria-expanded={expanded}
          accessibilityState={{ expanded }}
          accessibilityLabel={podWorkerSpoken(workers, now)}
          accessibilityHint={expanded ? chatJa.collapseWorkers : chatJa.expandWorkers}
          onPress={dock.toggle}
          style={({ pressed }) => [styles.head, pressed && { backgroundColor: theme.surfaceHover }]}
        >
          <Wave color={tone} size={18} />
          <Text numberOfLines={1} style={styles.headText}>
            <Text style={styles.headStrong}>{chatJa.activeWorkers(workers.active)}</Text>
            {line.task ? ` · ${line.task}` : ''}
          </Text>
          {elapsed ? <Text style={styles.elapsed}>{elapsed}</Text> : null}
          <Chevron color={theme.ink2} size={14} />
        </Pressable>
        {expanded ? (
          <ScrollView
            testID="pod-worker-bar-list"
            style={[styles.list, { maxHeight: dock.listMax }]}
            contentContainerStyle={styles.listContent}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {workers.rows.map((worker) => (
              <WorkerRow key={worker.key} worker={worker} now={now} styles={styles} theme={theme} />
            ))}
            {workers.unlisted > 0 ? (
              <Text style={styles.unlisted} testID="pod-worker-bar-unlisted">
                {chatJa.otherWorkers(workers.unlisted)}
              </Text>
            ) : null}
          </ScrollView>
        ) : null}
      </View>
    </View>
  )
}

function WorkerRow({
  worker,
  now,
  styles,
  theme
}: {
  worker: PodThreadWorker
  now: number
  styles: ReturnType<typeof createStyles>
  theme: PodTheme
}) {
  const state = podWorkerStateLabel(worker)
  const elapsed = podWorkerElapsed(worker.startedAt, now)
  const title = worker.title || 'ワーカー'
  return (
    <View
      style={styles.row}
      testID={`pod-worker-row-${worker.key}`}
      accessible
      accessibilityLabel={[title, state, worker.agent, elapsed ? `経過 ${elapsed}` : null]
        .filter(Boolean)
        .join('、')}
    >
      <View style={styles.rowTop}>
        <View style={[styles.dot, { backgroundColor: toneColor(theme, podWorkerTone(worker)) }]} />
        <Text numberOfLines={1} style={styles.rowState}>
          {state}
          {elapsed ? <Text style={styles.rowElapsed}>{` · ${elapsed}`}</Text> : null}
        </Text>
        {worker.agent ? (
          <Text numberOfLines={1} style={styles.agent}>
            {worker.agent}
          </Text>
        ) : null}
      </View>
      <Text numberOfLines={2} style={styles.rowTitle}>
        {title}
      </Text>
    </View>
  )
}

function toneColor(theme: PodTheme, tone: 'active' | 'needs' | 'quiet'): string {
  return tone === 'active' ? theme.online : tone === 'needs' ? theme.accent : theme.ink3
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    column: { width: '100%' },
    card: { backgroundColor: theme.surfaceSoft },
    head: {
      minHeight: POD_TOUCH,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 14,
      paddingRight: 12,
      paddingVertical: 8
    },
    dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
    headText: { flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 19, color: theme.ink2 },
    headStrong: { color: theme.online, fontWeight: '600' },
    elapsed: {
      flexShrink: 0,
      fontSize: 12.5,
      color: theme.ink3,
      fontVariant: ['tabular-nums']
    },
    list: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    listContent: { paddingVertical: 4 },
    row: { paddingHorizontal: 14, paddingVertical: 8, gap: 3 },
    rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rowState: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: '600', color: theme.ink },
    rowElapsed: { fontWeight: '400', color: theme.ink3 },
    agent: {
      flexShrink: 0,
      maxWidth: 110,
      fontSize: 11.5,
      fontWeight: '500',
      color: theme.ink2,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.borderStrong,
      borderRadius: 8,
      paddingHorizontal: 6,
      paddingVertical: 1,
      overflow: 'hidden'
    },
    rowTitle: { fontSize: 13.5, lineHeight: 19, color: theme.ink2, paddingLeft: 16 },
    unlisted: { fontSize: 12.5, color: theme.ink3, paddingHorizontal: 14, paddingVertical: 8 }
  })
}
