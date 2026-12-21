import { DeviceEventEmitter, NativeModules, Platform } from 'react-native'
import type { PodSpeechBridgeClip } from '../speech/pod-speech-bridge'
import type { PodSpeechPlayer } from '../speech/pod-speech-platform'

type SaboSpeechPlayer = {
  play(
    pcm16: string,
    sampleRate: number,
    frames: number,
    epoch: number
  ): Promise<'ended' | 'stopped'>
  stop(): void
}

/** What SaboSpeechPlayer.kt sends with a reading's epoch when the platform took the audio away. */
const INTERRUPTED = 'SaboSpeechInterrupted'

/** The player keeps one epoch line for the whole app, while each session counts from 0: every
 *  session reading gets the next number on it, so a new session never reuses a stopped one's. */
let lastNativeEpoch = 0

/** Sabo's Android player (SaboSpeechPlayer.kt): 16-bit PCM in base64, with audio focus. Null where
 *  the app has no such module (another platform, or a build without the Sabo plugin). */
export function podSpeechNativePlayer(): PodSpeechPlayer<PodSpeechBridgeClip<string>> | null {
  const native: SaboSpeechPlayer | undefined =
    Platform.OS === 'android' ? NativeModules.SaboSpeechPlayer : undefined
  if (!native) {
    return null
  }
  let reading: { epoch: number; native: number } | null = null
  const nativeEpoch = (epoch: number): number => {
    if (reading?.epoch !== epoch) {
      lastNativeEpoch += 1
      reading = { epoch, native: lastNativeEpoch }
    }
    return reading.native
  }
  return {
    play: (clip, epoch) =>
      native.play(clip.audio, clip.sampleRate, clip.frames, nativeEpoch(epoch)),
    stop: () => native.stop(),
    onInterrupted(listener) {
      const subscription = DeviceEventEmitter.addListener(INTERRUPTED, (lost: unknown) => {
        if (reading && lost === reading.native) {
          listener(reading.epoch)
        }
      })
      return () => subscription.remove()
    }
  }
}
