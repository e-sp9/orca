// "取り組み中": what a chat shows while its bot works on a reply and has no words out yet. The bot's
// small glyph and the line sit right on the canvas (no bubble), and a soft highlight crosses the
// letters from left to right, then rests. It runs on React Native's own Animated, one letter's
// opacity at a time; with Reduce Motion on, the line holds still at a steady tone.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AppState,
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View
} from 'react-native'
import type { PodGlyph, PodTranscript } from '../core/pod-chat-model'
import { POD_SHIMMER_CYCLE_MS, POD_SHIMMER_STILL, podShimmerRange } from '../core/pod-shimmer'
import { PodBotGlyph } from './PodBotGlyph'
import { usePodTheme } from './pod-theme'

const LABEL = '取り組み中'
const LETTERS = [...LABEL]

function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(true)
  useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => live && setReduced(enabled))
      .catch(() => {})
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => {
      live = false
      subscription?.remove()
    }
  }, [])
  return reduced
}

export function usePodReplyMotion(arrival: PodTranscript['arrival'], reading: boolean) {
  const reduced = useReduceMotion()
  const [background, setBackground] = useState(() => AppState.currentState !== 'active')
  const [skipped, skip] = useState(arrival)
  const revealing = useRef(false)
  const finish = useCallback(() => {
    if (revealing.current) {
      skip(arrival)
    }
  }, [arrival])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setBackground(state !== 'active')
    )
    return () => subscription?.remove()
  }, [])
  // Returning to the bottom or restoring motion must never replay a reply.
  const disabled = background || reduced || reading
  if (disabled && arrival && skipped !== arrival) {
    skip(arrival)
  }
  const live = useMemo(() => arrival && { ...arrival, revealing }, [arrival])
  return { reduced, finish, revealing, arrival: disabled || skipped === arrival ? undefined : live }
}

export function PodWorking({ glyph, reduced }: { glyph: PodGlyph; reduced: boolean }) {
  const theme = usePodTheme()
  const phase = useRef(new Animated.Value(0)).current
  const letters = useMemo(
    () =>
      LETTERS.map((_, index) =>
        phase.interpolate(podShimmerRange(index, LETTERS.length, theme.mode))
      ),
    [phase, theme.mode]
  )

  useEffect(() => {
    if (reduced) {
      return
    }
    phase.setValue(0)
    const loop = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: POD_SHIMMER_CYCLE_MS,
        easing: Easing.linear,
        // The web preview has no native animated module.
        useNativeDriver: Platform.OS !== 'web'
      })
    )
    loop.start()
    return () => loop.stop()
  }, [phase, reduced])

  return (
    <View
      testID="pod-working"
      accessible
      accessibilityRole="text"
      accessibilityLabel={LABEL}
      accessibilityLiveRegion="polite"
      style={styles.row}
    >
      <PodBotGlyph glyph={glyph} size={30} ringColor={theme.bg} />
      <View style={styles.letters} importantForAccessibility="no-hide-descendants">
        {LETTERS.map((letter, index) => (
          <Animated.Text
            key={index}
            allowFontScaling
            style={[
              styles.letter,
              { color: theme.ink, opacity: reduced ? POD_SHIMMER_STILL : letters[index] }
            ]}
          >
            {letter}
          </Animated.Text>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 40,
    paddingLeft: 2,
    paddingRight: 8
  },
  letters: { flexDirection: 'row', alignItems: 'center' },
  letter: { fontSize: 16, lineHeight: 24, fontWeight: '500', includeFontPadding: false }
})
