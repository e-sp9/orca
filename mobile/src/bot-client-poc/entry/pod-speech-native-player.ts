import { NativeModules, Platform } from 'react-native'
import type { PodSpeechBridgeClip } from '../speech/pod-speech-bridge'
import type { PodSpeechPlayer } from '../speech/pod-speech-session'

type SaboSpeechPlayer = {
  play(pcm16: string, sampleRate: number): Promise<'ended' | 'stopped'>
  stop(): void
}

/** Sabo's Android player (SaboSpeechPlayer.kt): 16-bit PCM in base64, with audio focus. Null where
 *  the app has no such module (another platform, or a build without the Sabo plugin). */
export function podSpeechNativePlayer(): PodSpeechPlayer<PodSpeechBridgeClip<string>> | null {
  const native: SaboSpeechPlayer | undefined =
    Platform.OS === 'android' ? NativeModules.SaboSpeechPlayer : undefined
  if (!native) {
    return null
  }
  return {
    play: (clip) => native.play(clip.audio, clip.sampleRate),
    stop: () => native.stop()
  }
}
