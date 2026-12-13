// A small chip in the composer's dock, "↑ 要確認 2", while cards waiting on the owner are scrolled up
// out of sight. It has a row of its own above the input, on the canvas, so it never lies over a
// message. A tap takes the chat back to the nearest waiting card.
import { useCallback, useState, useMemo, useEffect, type RefObject } from 'react'
import type { PodMessage } from '../core/pod-chat-model'
import {
  podReplyBeforeWaiting,
  podWaitingAbove,
  podWaitingIds,
  type PodRowBox
} from '../core/pod-waiting-jump'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { mediaJa } from '../locales/pod-media-ja'
import { ArrowUpIcon } from './PodIcons'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

export function usePodWaitingJumps(
  messages: readonly PodMessage[],
  boxes: RefObject<Map<string, PodRowBox>>,
  scrollY: RefObject<number>,
  coveredTop: number
) {
  const waiting = useMemo(() => podWaitingIds(messages), [messages])
  const latestReply = useMemo(
    () => podReplyBeforeWaiting(messages, waiting.length),
    [messages, waiting.length]
  )
  const [replyAbove, setReplyAbove] = useState<string | null>(null)
  const [above, setAbove] = useState<readonly string[]>([])
  const measureAbove = useCallback(() => {
    const visibleTop = scrollY.current + coveredTop
    const box = latestReply ? boxes.current.get(latestReply) : null
    setReplyAbove(box && box.top + box.height <= visibleTop ? latestReply : null)
    const next = podWaitingAbove(waiting, boxes.current, visibleTop)
    setAbove((previous) =>
      previous.length === next.length && previous.every((id, index) => id === next[index])
        ? previous
        : next
    )
  }, [waiting, coveredTop, latestReply, boxes, scrollY])
  useEffect(measureAbove, [measureAbove])

  return { latestReply, replyAbove, above, measureAbove }
}

/** The chip's row in the dock, for the chat's layout. */
export const POD_WAITING_CHIP_ROW = POD_MIN_TAP_TARGET

export function PodWaitingChip({
  count,
  onPress,
  onReply
}: {
  count: number
  onPress: () => void
  onReply?: () => void
}) {
  return (
    <View style={styles.row}>
      {count > 0 ? <JumpChip count={count} onPress={onPress} /> : null}
      {onReply ? <JumpChip onPress={onReply} /> : null}
    </View>
  )
}

function JumpChip({ count, onPress }: { count?: number; onPress: () => void }) {
  const theme = usePodTheme()
  return (
    <Pressable
      testID={count ? 'pod-jump-waiting' : 'pod-jump-reply'}
      accessibilityRole="button"
      accessibilityLabel={count ? mediaJa.jumpToWaiting(count) : mediaJa.latestReply}
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View
          pointerEvents="none"
          style={[
            styles.chip,
            {
              backgroundColor: pressed ? theme.surfaceHover : theme.surfaceSoft,
              borderColor: theme.floatingBorder
            }
          ]}
        >
          <ArrowUpIcon color={theme.ink2} size={12} />
          {count ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
          <Text style={[styles.text, { color: theme.ink }]}>
            {count ? mediaJa.waitingCount(count) : mediaJa.latestReply}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { gap: 8, height: POD_WAITING_CHIP_ROW, flexDirection: 'row', alignItems: 'center' },
  target: { minWidth: POD_MIN_TAP_TARGET, height: POD_MIN_TAP_TARGET, justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: 12.5, fontWeight: '600' }
})
