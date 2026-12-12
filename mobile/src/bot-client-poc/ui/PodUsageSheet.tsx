// 使用量とリミット: Claude, ChatGPT and Gemini, each window's share used beside what is left, a bar
// filling from the left as it is used, and when it resets on the phone's own clock. Calm in ink,
// 残りわずか in the status orange from 80%, 上限到達 in red at 100%. 今すぐ更新 and how old the
// reading is stay under the rows. Everything said here is PodChat's own words.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  POD_USAGE_GROUP_NAMES,
  POD_USAGE_ISSUE_TEXT,
  POD_USAGE_PROVIDER_NAMES,
  podUsageOldestUpdate,
  podUsageRowView,
  type PodUsageTone
} from '../core/pod-usage'
import type {
  PodUsageGroup,
  PodUsageProvider,
  PodUsageProviderId,
  PodUsageState,
  PodUsageWindow
} from '../core/pod-usage-model'
import { podUsageClock, podUsageDate, podUsageUpdatedText } from '../core/pod-usage-time'
import type { PodFocusTarget } from './PodOverlay'
import { RefreshIcon } from './PodMenuIcons'
import { PodGroup, usePodStackedControl } from './PodSettingsGroup'
import { PodSheet } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

const PAUSE_NOTE = '少し待つと再度更新できます'

const STATE_WORDS: Partial<Record<PodUsageProvider['state'], string>> = {
  loading: '読み込み中…',
  unread: '未取得',
  'not-set-up': '未設定',
  failed: '取得できません'
}

function toneColor(theme: PodTheme, tone: PodUsageTone): string {
  return tone === 'limit' ? theme.danger : tone === 'warning' ? theme.statusAccent : theme.ink
}

function UsageRow({
  provider,
  group,
  window,
  now,
  first,
  stacked
}: {
  provider: PodUsageProviderId
  group: PodUsageGroup['id']
  window: PodUsageWindow
  now: number
  first: boolean
  stacked: boolean
}) {
  const theme = usePodTheme()
  const view = podUsageRowView(provider, group, window, now)
  const color = toneColor(theme, view.tone)
  return (
    <View
      testID={`pod-usage-row-${provider}-${window.id}`}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={view.speech}
      accessibilityValue={{ min: 0, max: 100, now: view.shown }}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: theme.groupLine }]}
    >
      <View style={[styles.rowHead, stacked && styles.rowHeadStacked]}>
        <Text style={[styles.rowLabel, { color: theme.ink }]}>{view.label}</Text>
        <View style={[styles.rowValues, stacked && styles.rowValuesStacked]}>
          <Text style={[styles.used, { color: theme.ink }]}>{`${view.shown}% 使用`}</Text>
          {view.tone === 'limit' ? null : (
            <Text style={[styles.left, { color: theme.ink3 }]}>{`・ 残り ${view.remaining}%`}</Text>
          )}
          {view.tone === 'normal' ? null : (
            <Text style={[styles.badge, { color }]}>
              {view.tone === 'limit' ? '上限到達' : '残りわずか'}
            </Text>
          )}
        </View>
      </View>
      <View style={[styles.track, { backgroundColor: theme.surfaceHover }]}>
        {view.shown > 0 ? (
          <View style={[styles.fill, { width: `${view.shown}%`, backgroundColor: color }]} />
        ) : null}
        <View
          pointerEvents="none"
          style={[styles.trackOutline, { borderColor: theme.borderStrong }]}
        />
      </View>
      <Text
        style={[
          styles.reset,
          { color: view.tone === 'limit' ? theme.ink : theme.ink3 },
          view.tone === 'limit' && styles.resetStrong
        ]}
      >
        {view.reset}
      </Text>
    </View>
  )
}

function ProviderSection({
  provider,
  now,
  stacked
}: {
  provider: PodUsageProvider
  now: number
  stacked: boolean
}) {
  const theme = usePodTheme()
  const name = POD_USAGE_PROVIDER_NAMES[provider.id]
  const stateWord = provider.groups.length === 0 ? (STATE_WORDS[provider.state] ?? null) : null
  const notes: string[] = []
  if (provider.issue) {
    const at = provider.groups.length > 0 && provider.updatedAt !== null ? provider.updatedAt : null
    notes.push(
      `${at === null ? '' : `${podUsageClock(at, now)} 時点の値です。`}${POD_USAGE_ISSUE_TEXT[provider.issue]}`
    )
  }
  if (provider.state === 'ready' && provider.groups.length === 0) {
    notes.push('表示できる枠はありません')
  }
  if (provider.resetCredits) {
    const expires = provider.resetCredits.nextExpiresAt
    notes.push(
      `リセットクレジット：${provider.resetCredits.available}回分あり` +
        (expires !== null && expires > now ? `（次の失効 ${podUsageDate(expires)}）` : '')
    )
  }
  return (
    <View testID={`pod-usage-provider-${provider.id}`}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.headingText, { color: theme.ink2 }]}>
          {name}
        </Text>
        {stateWord ? (
          <Text style={[styles.headingState, { color: theme.ink3 }]}>{stateWord}</Text>
        ) : null}
      </View>
      {provider.groups.length > 0 ? (
        <PodGroup>
          {provider.groups.map((group, groupIndex) => {
            const groupName = POD_USAGE_GROUP_NAMES[group.id]
            return (
              <View
                key={group.id}
                style={groupIndex > 0 && { borderTopWidth: 1, borderTopColor: theme.groupBorder }}
              >
                {groupName ? (
                  <Text
                    accessibilityRole="header"
                    style={[styles.groupName, { color: theme.ink2 }]}
                  >
                    {groupName}
                  </Text>
                ) : null}
                {group.windows.map((window, index) => (
                  <UsageRow
                    key={window.id}
                    provider={provider.id}
                    group={group.id}
                    window={window}
                    now={now}
                    first={index === 0}
                    stacked={stacked}
                  />
                ))}
              </View>
            )
          })}
        </PodGroup>
      ) : null}
      {notes.map((note) => (
        <Text key={note} style={[styles.note, { color: theme.ink3 }]}>
          {note}
        </Text>
      ))}
    </View>
  )
}

function UsageFooter({
  state,
  connected,
  now,
  onRefresh
}: {
  state: PodUsageState
  connected: boolean
  now: number
  onRefresh: () => void
}) {
  const theme = usePodTheme()
  // The pause after an update is said in words, not counted down: a clock ticking every second
  // would keep a screen reader's view of the sheet changing for nothing.
  const pausing = state.refresh.availableAt !== null
  const running = state.refresh.running
  const disabled = running || pausing || !connected
  const updated = podUsageUpdatedText(podUsageOldestUpdate(state.usage), now)
  const completed = pausing && state.refresh.lastResult === 'ok'
  const label = running ? '更新中…' : completed ? '更新済み' : '今すぐ更新'
  const status = [
    connected ? null : '未接続',
    state.usage ? updated.text : null,
    state.usage && updated.stale ? '古い可能性があります' : null
  ].filter((part): part is string => part !== null)
  return (
    <View style={styles.footer}>
      <Pressable
        testID="pod-usage-refresh"
        accessibilityRole="button"
        accessibilityLabel={pausing ? `${label}。${PAUSE_NOTE}` : label}
        accessibilityState={{ disabled, busy: running }}
        disabled={disabled}
        onPress={onRefresh}
        style={({ pressed }) => [styles.refresh, pressed && { backgroundColor: theme.surfaceSoft }]}
      >
        <View
          style={[
            styles.refreshIcon,
            { backgroundColor: theme.surfaceSoft },
            disabled && styles.disabled
          ]}
        >
          <RefreshIcon color={theme.ink2} size={18} />
        </View>
        <View style={styles.refreshBody}>
          {/* Dimmed while it can't run; how long until it can stays readable under it. */}
          <Text style={[styles.refreshLabel, { color: theme.ink }, disabled && styles.disabled]}>
            {label}
          </Text>
          {pausing ? (
            <Text style={[styles.refreshDetail, { color: theme.ink3 }]}>{PAUSE_NOTE}</Text>
          ) : null}
        </View>
      </Pressable>
      {status.length > 0 ? (
        <View style={styles.status} testID="pod-usage-updated">
          {status.map((part) => (
            <Text
              key={part}
              style={[
                styles.statusText,
                { color: part === '古い可能性があります' ? theme.statusAccent : theme.ink3 }
              ]}
            >
              {part}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function SheetNotice({ children }: { children: string }) {
  const theme = usePodTheme()
  return <Text style={[styles.notice, { color: theme.ink3 }]}>{children}</Text>
}

export function PodUsageSheet(props: {
  state: PodUsageState
  connected: boolean
  now: number
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onRefresh: () => void
}) {
  const stacked = usePodStackedControl()
  const { state, connected } = props
  const providers = state.usage?.providers ?? []
  const nothingSetUp =
    providers.length > 0 && providers.every((provider) => provider.state === 'not-set-up')
  return (
    <PodSheet
      title="使用量とリミット"
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-usage"
      footer={
        <UsageFooter
          state={state}
          connected={connected}
          now={props.now}
          onRefresh={props.onRefresh}
        />
      }
    >
      <View style={styles.body}>
        {state.usage === null ? (
          <SheetNotice>
            {!connected
              ? 'ホストに接続すると表示されます'
              : state.status === 'unavailable'
                ? 'このホストでは使用量を読み取れません'
                : state.status === 'unreadable'
                  ? 'このバージョンでは使用量を表示できません'
                  : '使用量を読み込み中…'}
          </SheetNotice>
        ) : (
          <>
            {nothingSetUp ? (
              <SheetNotice>このホストでは Claude・ChatGPT・Gemini が設定されていません</SheetNotice>
            ) : null}
            {providers.map((provider) => (
              <ProviderSection
                key={provider.id}
                provider={provider}
                now={props.now}
                stacked={stacked}
              />
            ))}
          </>
        )}
      </View>
    </PodSheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingBottom: 8 },
  notice: { fontSize: 13.5, lineHeight: 20, textAlign: 'center', paddingVertical: 20 },
  heading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 8,
    paddingHorizontal: 6,
    paddingTop: 14,
    paddingBottom: 8
  },
  headingText: { fontSize: 13.5, fontWeight: '600', letterSpacing: 0.1 },
  headingState: { fontSize: 13 },
  groupName: { fontSize: 12.5, fontWeight: '600', paddingHorizontal: 16, paddingTop: 12 },
  row: { paddingHorizontal: 16, paddingTop: 11, paddingBottom: 12, gap: 7 },
  rowHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 10,
    rowGap: 2
  },
  rowHeadStacked: { flexDirection: 'column', alignItems: 'stretch' },
  rowLabel: { fontSize: 15, fontWeight: '500' },
  rowValues: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    columnGap: 6,
    flexShrink: 1
  },
  rowValuesStacked: { justifyContent: 'flex-start' },
  used: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  left: { fontSize: 13.5, fontVariant: ['tabular-nums'] },
  badge: { fontSize: 13.5, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  trackOutline: { ...StyleSheet.absoluteFill, borderRadius: 3, borderWidth: 1 },
  fill: { height: 6, borderRadius: 3, minWidth: 4 },
  reset: { fontSize: 12.5, lineHeight: 17 },
  resetStrong: { fontWeight: '600' },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingTop: 8 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 2
  },
  refresh: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: POD_MIN_TAP_TARGET + 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    flexShrink: 1
  },
  disabled: { opacity: 0.42 },
  refreshIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  refreshBody: { flexShrink: 1 },
  refreshLabel: { fontSize: 15.5 },
  refreshDetail: { fontSize: 12, marginTop: 2 },
  status: { alignItems: 'flex-end', paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  statusText: { fontSize: 12.5, lineHeight: 17, textAlign: 'right' }
})
