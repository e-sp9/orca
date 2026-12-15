// What the talk list shows when its bot list failed after the transport's own repeats: a card with
// 再試行 where there are no bots to show (never beside "no bots"), or a slim row above a list it
// couldn't refresh. Monochrome like the rest of the list; each 再試行 is a full 44pt target.
import { connectionJa } from '../locales/pod-connection-ja'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PodHostLink } from '../core/pod-chat-model'
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodReadFailure } from '../core/pod-read-recovery'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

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
        accessibilityLabel={onOpenHost ? connectionJa.retryConnection : connectionJa.retryList}
        onPress={onRetry}
        style={({ pressed }) => [
          compact ? styles.compactAction : styles.retry,
          pressed && styles.pressed
        ]}
      >
        <Text style={compact ? styles.staleRetryText : styles.retryText}>{connectionJa.retry}</Text>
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
      <Text style={styles.failureTitle}>{title ?? connectionJa.listFailed}</Text>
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
      accessibilityLabel={`最新の一覧を読み込めませんでした${failure.reason ? `。${failure.reason}` : ''}`}
    >
      <Text numberOfLines={2} style={styles.staleText}>
        最新の一覧を読み込めませんでした
      </Text>
      <Pressable
        testID="pod-bots-stale-retry"
        accessibilityRole="button"
        accessibilityLabel={connectionJa.retryList}
        onPress={onRetry}
        style={({ pressed }) => [styles.staleRetry, pressed && styles.pressed]}
      >
        <Text style={styles.staleRetryText}>{connectionJa.retry}</Text>
      </Pressable>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    failure: {
      marginHorizontal: 14,
      marginTop: 10,
      paddingHorizontal: 18,
      paddingTop: 18,
      paddingBottom: 16,
      gap: 6,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.borderStrong
    },
    failureTitle: { fontSize: 15, fontWeight: '600', color: theme.ink, letterSpacing: -0.1 },
    failureReason: { fontSize: 13.5, lineHeight: 19, color: theme.ink2 },
    failureDetail: { fontSize: 11.5, lineHeight: 16, color: theme.ink3 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    retry: {
      alignSelf: 'flex-start',
      minWidth: 96,
      height: POD_TOUCH,
      paddingHorizontal: 22,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    retryText: { fontSize: 14, fontWeight: '600', color: theme.pillButtonText },
    pressed: { opacity: 0.72 },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border
    },
    compactAction: {
      minHeight: POD_TOUCH,
      minWidth: POD_TOUCH,
      paddingHorizontal: 6,
      alignItems: 'center',
      justifyContent: 'center'
    },
    staleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 12,
      marginTop: 6,
      marginBottom: 2,
      paddingLeft: 14,
      paddingRight: 4,
      minHeight: 52,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.border
    },
    staleText: { flex: 1, fontSize: 13, color: theme.ink2 },
    staleRetry: {
      minWidth: 72,
      height: POD_TOUCH,
      paddingHorizontal: 14,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillSecondary
    },
    staleRetryText: { fontSize: 13, fontWeight: '600', color: theme.pillSecondaryText }
  })
}
