// A reading's windows as the usage sheet draws them: each one's share used beside what is left, a
// bar filling from the left as it is used, and when it resets on the phone's own clock, under the
// small heading of its group (Gemini's own models, the Claude and GPT ones it serves). Used for the
// card of the login in use and for another login's opened row alike.
import { usageJa } from '../locales/pod-usage-ja'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { POD_USAGE_GROUP_NAMES, podUsageRowView, type PodUsageTone } from '../core/pod-usage'
import type { PodUsageGroup, PodUsageProviderId, PodUsageWindow } from '../core/pod-usage-model'
import { usePodTheme, type PodTheme } from './pod-theme'

export function podUsageToneColor(theme: PodTheme, tone: PodUsageTone): string {
  return tone === 'limit' ? theme.danger : tone === 'warning' ? theme.statusAccent : theme.ink
}

function UsageRow({
  provider,
  group,
  window,
  now,
  first,
  stacked,
  testID
}: {
  provider: PodUsageProviderId
  group: PodUsageGroup['id']
  window: PodUsageWindow
  now: number
  first: boolean
  stacked: boolean
  testID: string
}) {
  const theme = usePodTheme()
  const view = podUsageRowView(provider, group, window, now)
  const color = podUsageToneColor(theme, view.awaitingUpdate ? 'normal' : view.tone)
  const atLimit = !view.awaitingUpdate && view.tone === 'limit'
  return (
    <View
      testID={testID}
      accessible
      role={Platform.OS === 'web' && view.awaitingUpdate ? 'group' : undefined}
      accessibilityRole={view.awaitingUpdate ? undefined : 'progressbar'}
      accessibilityLabel={view.speech}
      accessibilityValue={view.awaitingUpdate ? undefined : { min: 0, max: 100, now: view.shown }}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: theme.groupLine }]}
    >
      <View style={[styles.rowHead, stacked && styles.rowHeadStacked]}>
        <Text style={[styles.rowLabel, { color: theme.ink }]}>{view.label}</Text>
        {view.awaitingUpdate ? null : (
          <View style={[styles.rowValues, stacked && styles.rowValuesStacked]}>
            <Text style={[styles.used, { color: theme.ink }]}>{usageJa.used(view.shown)}</Text>
            {atLimit ? null : (
              <Text style={[styles.left, { color: theme.ink3 }]}>
                {usageJa.remaining(view.remaining)}
              </Text>
            )}
            {view.tone === 'normal' ? null : (
              <Text style={[styles.badge, { color }]}>{atLimit ? usageJa.limit : usageJa.low}</Text>
            )}
          </View>
        )}
      </View>
      {view.awaitingUpdate ? null : (
        <View style={[styles.track, { backgroundColor: theme.surfaceHover }]}>
          {view.shown > 0 ? (
            <View style={[styles.fill, { width: `${view.shown}%`, backgroundColor: color }]} />
          ) : null}
          <View
            pointerEvents="none"
            style={[styles.trackOutline, { borderColor: theme.borderStrong }]}
          />
        </View>
      )}
      <Text
        style={[
          styles.reset,
          { color: atLimit ? theme.ink : theme.ink3 },
          atLimit && styles.resetStrong
        ]}
      >
        {view.reset}
      </Text>
    </View>
  )
}

/**
 * Every group of a reading, each window a row. `lined`: the first group draws a line above it (it
 * follows another part of the same card). `scope` tells apart the rows of one login from another's.
 */
export function PodUsageGroups({
  provider,
  groups,
  now,
  stacked,
  lined = false,
  scope
}: {
  provider: PodUsageProviderId
  groups: readonly PodUsageGroup[]
  now: number
  stacked: boolean
  lined?: boolean
  /** The testID prefix: `pod-usage-row-<provider>` for the card, another for another login. */
  scope?: string
}) {
  const theme = usePodTheme()
  const prefix = scope ?? `pod-usage-row-${provider}`
  return groups.map((group, groupIndex) => {
    const groupName = POD_USAGE_GROUP_NAMES[group.id]
    return (
      <View
        key={group.id}
        style={
          (groupIndex > 0 || lined) && {
            borderTopWidth: 1,
            borderTopColor: groupIndex > 0 ? theme.groupBorder : theme.groupLine
          }
        }
      >
        {groupName ? (
          <Text accessibilityRole="header" style={[styles.groupName, { color: theme.ink2 }]}>
            {groupName}
          </Text>
        ) : null}
        {group.windows.map((window, index) => (
          <UsageRow
            key={window.id}
            provider={provider}
            group={group.id}
            window={window}
            now={now}
            first={index === 0}
            stacked={stacked}
            testID={`${prefix}-${window.id}`}
          />
        ))}
      </View>
    )
  })
}

const styles = StyleSheet.create({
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
  resetStrong: { fontWeight: '600' }
})
