// One chat in the chat sheet: its icon, title, last line and marks (shown, its shelf, waiting,
// replying, when). A chat other than Home opens its tidy-up sheet on a long press (a right click on
// the web) and on the ⋯ at the row's end, a full-size target of its own.
import { threadsJa } from '../locales/pod-threads-ja'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodThread } from '../core/pod-chat-model'
import { podThreadPastBadge, type PodThreadShelf } from '../core/pod-thread-shelves'
import { podThreadIsRun, podThreadTitle, type PodThreadFilter } from '../core/pod-thread-switch'
import { podThreadWorkerMark, podThreadWorkers } from '../core/pod-workers'
import { CheckIcon, MoreIcon } from './PodIcons'
import { ChatIcon, HomeIcon, PulseIcon } from './PodMenuIcons'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { podContextMenu } from './pod-context-menu'
import { podPressKeys } from './pod-press-keys'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

/** A row's mark, left off where the filter already says it (過去 under 過去の履歴). */
export function podThreadRowBadge(
  thread: PodThread,
  shelf: PodThreadShelf,
  filter: PodThreadFilter
): string | null {
  const badge = podThreadPastBadge(thread, shelf)
  return (filter === 'past' && badge === '過去') || (filter === 'hidden' && shelf === 'hidden')
    ? null
    : badge
}

export function PodThreadRow({
  thread,
  shelf,
  badge,
  needs,
  current,
  now,
  onPick,
  onActions
}: {
  thread: PodThread
  shelf: PodThreadShelf
  /** Where a row from another shelf came from (a search, a filter across shelves). */
  badge: string | null
  needs: number
  current: boolean
  now: number
  onPick: (thread: PodThread, shelf: PodThreadShelf, origin: PodFocusTarget) => void
  onActions: ((origin: PodFocusTarget) => void) | null
}) {
  const theme = usePodTheme()
  const Icon = thread.home ? HomeIcon : podThreadIsRun(thread) ? PulseIcon : ChatIcon
  const title = podThreadTitle(thread)
  const time = podRelativeTime(thread.lastActiveAt, now)
  const running = thread.live === 'replying'
  const quiet = shelf !== 'open'
  // Its workers on a line of their own: what they are doing, under the chat's last words.
  const workers = podThreadWorkers(thread)
  const workerMark = podThreadWorkerMark(workers)
  const workerTone =
    workers.active > 0
      ? theme.online
      : workers.rows.some((row) => row.state === 'needs-you')
        ? theme.accent
        : theme.ink3
  return (
    <View style={styles.rowLine}>
      <Pressable
        testID={`pod-thread-${thread.chatId}`}
        accessibilityRole="radio"
        aria-checked={current}
        accessibilityState={{ checked: current }}
        accessibilityHint={onActions ? threadsJa.holdToOrganize : undefined}
        onPress={(event) => onPick(thread, shelf, podPressOrigin(event))}
        delayLongPress={380}
        onLongPress={onActions ? (event) => onActions(podPressOrigin(event)) : undefined}
        {...(onActions ? podContextMenu(onActions) : {})}
        {...podPressKeys((row) => row.click(), 'radio')}
        style={({ pressed }) => [
          styles.row,
          (pressed || current) && { backgroundColor: theme.surfaceSoft }
        ]}
      >
        <View
          style={[
            styles.icon,
            { backgroundColor: current ? theme.surfaceHover : theme.surfaceSoft }
          ]}
        >
          <Icon size={17} color={quiet ? theme.ink3 : theme.ink2} />
        </View>
        <View style={styles.body}>
          <Text numberOfLines={2} style={[styles.title, { color: quiet ? theme.ink2 : theme.ink }]}>
            {title}
          </Text>
          {thread.preview ? (
            <Text numberOfLines={1} style={[styles.detail, { color: theme.ink3 }]}>
              {thread.preview}
            </Text>
          ) : null}
          {workerMark ? (
            <View style={styles.workerLine} testID={`pod-thread-workers-${thread.chatId}`}>
              <View style={[styles.dot, styles.workerDot, { backgroundColor: workerTone }]} />
              <Text numberOfLines={2} style={[styles.workerText, { color: theme.ink2 }]}>
                <Text style={styles.workerHead}>{workerMark}</Text>
                {workers.lead?.title ? ` · ${workers.lead.title}` : ''}
              </Text>
            </View>
          ) : null}
          <View style={styles.meta}>
            {current ? (
              <View style={styles.mark}>
                <CheckIcon size={12} color={theme.ink} />
                <Text style={[styles.small, { color: theme.ink }]}>{threadsJa.current}</Text>
              </View>
            ) : null}
            {badge ? (
              <Text
                style={[styles.badge, { color: theme.ink2, backgroundColor: theme.surfaceSoft }]}
              >
                {badge}
              </Text>
            ) : null}
            {needs > 0 ? (
              <Text
                style={[
                  styles.badge,
                  { color: theme.statusAccent, backgroundColor: theme.accentSoft }
                ]}
              >
                {threadsJa.needsYou} {needs}
              </Text>
            ) : null}
            {running ? (
              <View style={styles.mark}>
                <View style={[styles.dot, { backgroundColor: theme.online }]} />
                <Text style={[styles.small, { color: theme.ink2 }]}>{threadsJa.running}</Text>
              </View>
            ) : null}
            {time ? <Text style={[styles.small, { color: theme.ink3 }]}>{time}</Text> : null}
          </View>
        </View>
      </Pressable>
      {onActions ? (
        <Pressable
          testID={`pod-thread-more-${thread.chatId}`}
          accessibilityRole="button"
          accessibilityLabel={threadsJa.organizeMenu(title)}
          onPress={(event) => onActions(podPressOrigin(event))}
          style={({ pressed }) => [styles.more, pressed && { backgroundColor: theme.surfaceSoft }]}
        >
          <MoreIcon size={18} color={theme.ink2} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  row: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14
  },
  more: {
    width: POD_MIN_TAP_TARGET,
    height: POD_MIN_TAP_TARGET,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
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
  workerLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, minWidth: 0 },
  workerText: { flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 17 },
  workerDot: { marginTop: 5.5 },
  workerHead: { fontWeight: '600' }
})
