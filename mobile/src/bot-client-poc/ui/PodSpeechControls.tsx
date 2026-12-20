// Reading aloud's three controls, each hidden where the platform has no speech: the hands-free
// switch beside the composer's send button, the bar above the composer while a reply is read (or the
// model is fetched, or failed), and the speaker on each bot reply's heading.
import { useMemo, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { speechJa } from '../locales/pod-speech-ja'
import type { PodSpeechState } from '../speech/pod-speech-session'
import { podSpeechTurnText, type PodSpeechTurn } from '../speech/pod-speech-turns'
import { CloseIcon } from './PodIcons'
import { usePodSpeech, usePodSpeechSession } from './pod-speech-context'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

/** The composer's round buttons. */
const ROUND = 38
const NO_SUBSCRIPTION = () => () => {}
const NO_KEY = () => null

function SpeakerIcon({
  color,
  size = 19,
  waves
}: {
  color: string
  size?: number
  waves: boolean
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
        fill="none"
      />
      {waves ? (
        <Path
          d="M15.5 9.2A4 4 0 0 1 15.5 14.8 M18.3 6.6A7.6 7.6 0 0 1 18.3 17.4"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          fill="none"
        />
      ) : null}
    </Svg>
  )
}

function StopIcon({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={5} y={5} width={14} height={14} rx={3} fill={color} />
    </Svg>
  )
}

/** The switch beside the send button: on, new replies in this chat are read as they arrive. */
export function PodSpeechToggle() {
  const speech = usePodSpeech()
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  if (!speech) {
    return null
  }
  const on = speech.state.handsfree
  return (
    <Pressable
      testID="pod-speech-toggle"
      accessibilityRole="switch"
      accessibilityLabel={speechJa.handsfree}
      accessibilityHint={speechJa.handsfreeHint}
      accessibilityState={{ checked: on }}
      hitSlop={6}
      onPress={() => {
        if (!on) {
          speech.unlock?.()
        }
        speech.session.setHandsfree(!on)
      }}
      style={({ pressed }) => [styles.round, on && styles.roundOn, pressed && styles.pressed]}
    >
      <SpeakerIcon color={on ? theme.accent : theme.ink} waves={on} />
    </Pressable>
  )
}

type BarContent = { text: string; action: 'stop' | 'retry' | null; failed: boolean }

function barContent(state: PodSpeechState): BarContent | null {
  if (state.failure) {
    return { text: state.failure, action: 'retry', failed: true }
  }
  const fetching =
    state.model === 'preparing'
      ? speechJa.fetching(state.progress === null ? null : Math.round(state.progress * 100))
      : null
  if (state.current) {
    const text = state.current.playing ? speechJa.speaking : (fetching ?? speechJa.waiting)
    return { text, action: 'stop', failed: false }
  }
  return state.handsfree && fetching ? { text: fetching, action: null, failed: false } : null
}

/** Above the composer while there is something to say: reading, fetching the model, a failure. */
export function PodSpeechBar() {
  const speech = usePodSpeech()
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const content = speech ? barContent(speech.state) : null
  if (!speech || !content) {
    return null
  }
  const { session } = speech
  return (
    <View testID="pod-speech-bar" style={styles.bar} accessibilityLiveRegion="polite">
      {content.failed ? null : <SpeakerIcon color={theme.ink2} size={17} waves />}
      <Text numberOfLines={2} style={[styles.barText, content.failed && styles.barFailed]}>
        {content.text}
      </Text>
      {content.action ? (
        <Pressable
          testID={`pod-speech-${content.action}`}
          accessibilityRole="button"
          accessibilityLabel={content.action === 'stop' ? speechJa.stopReply : speechJa.retry}
          onPress={() => {
            if (content.action === 'stop') {
              session.stop()
            } else {
              speech.unlock?.()
              session.retry()
            }
          }}
          style={({ pressed }) => [styles.barAction, pressed && styles.pressed]}
        >
          {content.action === 'stop' ? <StopIcon color={theme.ink} size={12} /> : null}
          <Text style={styles.barActionText}>
            {content.action === 'stop' ? speechJa.stop : speechJa.retry}
          </Text>
        </Pressable>
      ) : null}
      {content.failed ? (
        <Pressable
          testID="pod-speech-dismiss"
          accessibilityRole="button"
          accessibilityLabel={speechJa.dismiss}
          onPress={session.dismissFailure}
          style={({ pressed }) => [styles.barClose, pressed && styles.pressed]}
        >
          <CloseIcon color={theme.ink2} size={12} />
        </Pressable>
      ) : null}
    </View>
  )
}

/** The speaker on a bot reply's heading: reads the turn, or stops it while it is being read. */
export function PodSpeechReplyButton({ turn }: { turn: PodSpeechTurn }) {
  const speech = usePodSpeechSession()
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const session = speech?.session
  const key = useSyncExternalStore(
    session?.subscribe ?? NO_SUBSCRIPTION,
    session ? () => session.getState().current?.key ?? null : NO_KEY,
    session ? () => session.getState().current?.key ?? null : NO_KEY
  )
  if (!speech || !session) {
    return null
  }
  const active = key !== null && (key === turn.key || turn.ids.includes(key))
  return (
    <Pressable
      testID={`pod-speech-reply-${turn.ids[0] ?? turn.key}`}
      accessibilityRole="button"
      accessibilityLabel={active ? speechJa.stopReply : speechJa.play}
      hitSlop={10}
      onPress={() => {
        if (active) {
          session.stop()
          return
        }
        speech.unlock?.()
        session.speak(turn.key, podSpeechTurnText(turn), 'manual')
      }}
      style={({ pressed }) => [
        styles.reply,
        active && styles.replyActive,
        pressed && styles.pressed
      ]}
    >
      {active ? (
        <StopIcon color={theme.accent} size={13} />
      ) : (
        <SpeakerIcon color={theme.ink3} size={16} waves />
      )}
    </Pressable>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    round: {
      width: ROUND,
      height: ROUND,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center'
    },
    roundOn: { backgroundColor: theme.accentSoft },
    pressed: { opacity: 0.7 },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 40,
      paddingLeft: 12,
      paddingRight: 4,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      backgroundColor: theme.surface
    },
    barText: { flex: 1, minWidth: 0, paddingVertical: 5, fontSize: 12.5, color: theme.ink2 },
    barFailed: { color: theme.accent, fontWeight: '600' },
    barAction: {
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 9,
      borderRadius: 14
    },
    barActionText: { fontSize: 12.5, fontWeight: '600', color: theme.ink },
    barClose: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center'
    },
    reply: {
      marginLeft: 'auto',
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center'
    },
    replyActive: { backgroundColor: theme.accentSoft }
  })
}
