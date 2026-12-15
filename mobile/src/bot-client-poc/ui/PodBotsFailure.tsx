import { listJa } from '../locales/pod-list-ja'
import { connectionJa } from '../locales/pod-connection-ja'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PodHostLink } from '../core/pod-chat-model'
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodReadFailure } from '../core/pod-read-recovery'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

type Props = { failure: PodReadFailure; onRetry: () => void }

function PendingConnection({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 1500)
    return () => clearTimeout(timer)
  }, [])
  return visible ? children : null
}

export function PodConnectionNotice({
  compact,
  host,
  failed,
  onRetry,
  onOpenHost
}: {
  compact?: boolean
  host: PodHostLink
  failed: boolean
  onRetry: () => void
  onOpenHost: (event: GestureResponderEvent) => void
}) {
  const auth = host.connectionDetail === 'auth-failed'
  const unavailable = host.state === 'disconnected' || failed
  const labels = compact ? connectionJa.compact : connectionJa
  const title = auth
    ? labels.authFailed
    : unavailable
      ? labels.unavailable
      : host.connectionDetail === 'reconnecting'
        ? labels.reconnecting
        : labels.connecting
  const reason = auth ? connectionJa.checkPairing : unavailable ? connectionJa.checkNetwork : null
  const notice = (
    <PodBotsFailure
      compact={compact}
      title={title}
      failure={{ reason, detail: null }}
      onRetry={onRetry}
      onOpenHost={onOpenHost}
    />
  )
  return host.state === 'connecting' && !host.connectionDetail && !failed ? (
    <PendingConnection>{notice}</PendingConnection>
  ) : (
    notice
  )
}

export function PodBotsFailure({
  compact,
  failure,
  onRetry,
  title,
  onOpenHost
}: Props & {
  compact?: boolean
  title?: string
  onOpenHost?: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const actions = (
    <>
      <Pressable
        testID="pod-bots-retry"
        accessibilityRole="button"
        accessibilityLabel={onOpenHost ? connectionJa.retryConnection : listJa.retryList}
        onPress={onRetry}
        style={({ pressed }) => [
          compact ? styles.compactAction : styles.retry,
          pressed && styles.pressed
        ]}
      >
        <Text style={compact ? styles.compactRetryText : styles.retryText}>{listJa.retry}</Text>
      </Pressable>
      {onOpenHost ? (
        <Pressable
          testID="pod-bots-settings"
          accessibilityRole="button"
          onPress={onOpenHost}
          style={({ pressed }) => [
            compact ? styles.compactAction : styles.staleRetry,
            pressed && styles.pressed
          ]}
        >
          <Text style={styles.staleRetryText}>{connectionJa.settings}</Text>
        </Pressable>
      ) : null}
    </>
  )
  if (compact) {
    return (
      <View testID="pod-connection-bar" style={styles.bar}>
        <Text style={styles.staleText}>{title}</Text>
        {actions}
      </View>
    )
  }
  return (
    <View testID="pod-bots-failure" style={styles.failure}>
      <Text style={styles.failureTitle}>{title ?? listJa.failed}</Text>
      {failure.reason ? <Text style={styles.failureReason}>{failure.reason}</Text> : null}
      {failure.detail ? (
        <Text selectable numberOfLines={3} style={styles.failureDetail}>
          {failure.detail}
        </Text>
      ) : null}
      <View style={styles.actions}>{actions}</View>
    </View>
  )
}

export function PodBotsStaleRow({ failure, onRetry }: Props) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  return (
    <View
      testID="pod-bots-stale"
      style={styles.staleRow}
      accessible
      accessibilityLabel={listJa.stale(failure.reason)}
    >
      <Text numberOfLines={2} style={styles.staleText}>
        {listJa.staleMessage}
      </Text>
      <Pressable
        testID="pod-bots-stale-retry"
        accessibilityRole="button"
        accessibilityLabel={listJa.retryList}
        onPress={onRetry}
        style={({ pressed }) => [styles.staleRetry, pressed && styles.pressed]}
      >
        <Text style={styles.staleRetryText}>{listJa.retry}</Text>
      </Pressable>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    failure: {
      marginHorizontal: 14,
      marginTop: 14,
      padding: 16,
      gap: 6,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.borderStrong
    },
    failureTitle: { fontSize: 16, fontWeight: '700', color: theme.ink },
    failureReason: { fontSize: 14, lineHeight: 21, color: theme.ink2 },
    failureDetail: { fontSize: 12, lineHeight: 16, color: theme.ink3 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    retry: {
      alignSelf: 'flex-start',
      minWidth: 96,
      minHeight: POD_MIN_TAP_TARGET,
      paddingHorizontal: 22,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    retryText: { fontSize: 14, fontWeight: '600', color: theme.pillButtonText },
    pressed: { opacity: 0.72 },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: 16,
      paddingRight: 8,
      backgroundColor: theme.surfaceSoft,
      borderBottomWidth: 1,
      borderColor: theme.border
    },
    compactRetryText: { fontSize: 13, fontWeight: '700', color: theme.accent },
    compactAction: {
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center'
    },
    staleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 14,
      marginTop: 6,
      marginBottom: 2,
      paddingLeft: 14,
      paddingRight: 4,
      minHeight: 52,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border
    },
    staleText: { flex: 1, fontSize: 13, color: theme.ink2 },
    staleRetry: {
      minWidth: 72,
      minHeight: POD_MIN_TAP_TARGET,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillSecondary
    },
    staleRetryText: { fontSize: 13, fontWeight: '600', color: theme.pillSecondaryText }
  })
}
