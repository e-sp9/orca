// What the talk list shows when its bot list failed after the transport's own repeats: a card with
// 再試行 where there are no bots to show (never beside "no bots"), or a slim row above a list it
// couldn't refresh. Monochrome like the rest of the list; each 再試行 is a full 44pt target.
import { listJa } from '../locales/pod-list-ja'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodReadFailure } from '../core/pod-read-recovery'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'

type Props = { failure: PodReadFailure; onRetry: () => void }

export function PodBotsFailure({ failure, onRetry }: Props) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  return (
    <View testID="pod-bots-failure" style={styles.failure}>
      <Text style={styles.failureTitle}>{listJa.failed}</Text>
      {failure.reason ? <Text style={styles.failureReason}>{failure.reason}</Text> : null}
      {failure.detail ? (
        <Text selectable numberOfLines={3} style={styles.failureDetail}>
          {failure.detail}
        </Text>
      ) : null}
      <Pressable
        testID="pod-bots-retry"
        accessibilityRole="button"
        accessibilityLabel={listJa.retryList}
        onPress={onRetry}
        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
      >
        <Text style={styles.retryText}>{listJa.retry}</Text>
      </Pressable>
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
    retry: {
      alignSelf: 'flex-start',
      minWidth: 96,
      height: POD_TOUCH,
      marginTop: 10,
      paddingHorizontal: 22,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    retryText: { fontSize: 14, fontWeight: '600', color: theme.pillButtonText },
    pressed: { opacity: 0.72 },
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
