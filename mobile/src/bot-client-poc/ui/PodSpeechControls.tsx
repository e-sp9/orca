// Reading aloud's three controls, each hidden where the platform has no speech: the hands-free
// switch beside the composer's send button, the bar above the composer while a reply is read (or the
// model is fetched, or failed), and the speaker on each bot reply's heading.
import { useMemo, useSyncExternalStore } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { speechJa } from '../locales/pod-speech-ja'
import { podSpeechBarContent } from '../speech/pod-speech-bar'
import { podSpeechTurnText, type PodSpeechTurn } from '../speech/pod-speech-turns'
import { CloseIcon } from './PodIcons'
import { podPressKeys } from './pod-press-keys'
import { usePodSpeech, usePodSpeechSession } from './pod-speech-context'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

/** The composer's round buttons, as drawn. */
const ROUND = 38
/** A reply's speaker, as drawn. */
const SPEAKER = 28
// What a finger can hit is a real 48 dp box around each drawing, laid over the row by negative
// margins so the composer and the heading keep their height. A hitSlop would not do: Android takes
// a touch outside a parent only within its children's laid-out overflow, which a hitSlop isn't.
// The drawing is never flattened away (collapsable): while it has no tint it would be, and Android
// then drew the tint it gains when on (or reading) without its rounded corners.
const ROUND_OVERHANG = (POD_MIN_TAP_TARGET - ROUND) / 2
const SPEAKER_OVERHANG = (POD_MIN_TAP_TARGET - SPEAKER) / 2
/** The heading sits 9 above its bubble (pod-message-styles' author): the speaker's box reaches a
 *  little higher than lower, so it stops short of the bubble's text. */
const SPEAKER_LIFT = 2
/** Beside the toggle, the input's and the send button's own targets (its hitSlop is 6) stay clear. */
const ROUND_SIDE = -2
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
  const web = Platform.OS === 'web'
  const toggle = () => {
    if (!on) {
      speech.unlock?.()
    }
    speech.session.setHandsfree(!on)
  }
  return (
    <Pressable
      {...(web ? podPressKeys(toggle, 'switch') : undefined)}
      testID="pod-speech-toggle"
      accessibilityRole="switch"
      accessibilityLabel={speechJa.handsfree}
      accessibilityHint={speechJa.handsfreeHint}
      accessibilityState={web ? undefined : { checked: on }}
      aria-checked={web ? on : undefined}
      onPress={toggle}
      style={styles.roundTarget}
    >
      {({ pressed }) => (
        <View
          collapsable={false}
          style={[styles.round, on && styles.roundOn, pressed && styles.pressed]}
        >
          <SpeakerIcon color={on ? theme.accent : theme.ink} waves={on} />
        </View>
      )}
    </Pressable>
  )
}

/** Above the composer while there is something to say: reading, fetching the model, a failure. */
export function PodSpeechBar() {
  const speech = usePodSpeech()
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const content = speech ? podSpeechBarContent(speech.state) : null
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
      onPress={() => {
        if (active) {
          session.stop()
          return
        }
        speech.unlock?.()
        session.speak(turn.key, podSpeechTurnText(turn), 'manual')
      }}
      style={styles.replyTarget}
    >
      {({ pressed }) => (
        <View
          collapsable={false}
          style={[styles.reply, active && styles.replyActive, pressed && styles.pressed]}
        >
          {active ? (
            <StopIcon color={theme.accent} size={13} />
          ) : (
            <SpeakerIcon color={theme.ink3} size={16} waves />
          )}
        </View>
      )}
    </Pressable>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    roundTarget: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      marginVertical: -ROUND_OVERHANG,
      marginHorizontal: ROUND_SIDE,
      alignItems: 'center',
      justifyContent: 'center'
    },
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
    replyTarget: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      marginLeft: 'auto',
      marginRight: -SPEAKER_OVERHANG,
      marginTop: -SPEAKER_OVERHANG - SPEAKER_LIFT,
      marginBottom: -SPEAKER_OVERHANG + SPEAKER_LIFT,
      // The drawing stays where the heading's row centres it.
      paddingTop: SPEAKER_LIFT * 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    reply: {
      width: SPEAKER,
      height: SPEAKER,
      borderRadius: SPEAKER / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    replyActive: { backgroundColor: theme.accentSoft }
  })
}
