// What a platform gives reading aloud (pod-speech-session.ts): an engine that turns sentences into
// audio (a Web Worker in the browser, a hidden WebView on the phone) and a player for that audio
// (Web Audio, or the Android audio track).

/** Synthesized audio of one sentence; the platform's clip adds its samples. */
export type PodSpeechClip = { readonly sampleRate: number; readonly frames: number }

export type PodSpeechPrepared = {
  /** The model came from the device's cache, with nothing downloaded. */
  cached: boolean
  /** Bytes downloaded for it (0 when cached). */
  bytes: number
}

export type PodSpeechEngine<C extends PodSpeechClip> = {
  /** Downloads (or reads from the cache) and starts the model; `progress` gets the fraction
   *  received, null while the size is unknown. Resolves once it can speak. */
  prepare(progress: (fraction: number | null) => void): Promise<PodSpeechPrepared>
  /** One sentence's audio, or null when it has nothing to say. */
  synthesize(sentence: string, epoch: number): Promise<C | null>
  /** Drops every sentence of an epoch below `epoch` that has not been synthesized yet. */
  cancel(epoch: number): void
  /** Calls `listener` when the engine went away (its page died): the model must start again. */
  onLost?(listener: () => void): () => void
}

export type PodSpeechPlayer<C extends PodSpeechClip> = {
  /** Plays one sentence of the reading `epoch`. 'stopped' when `stop` cut it short or the platform
   *  took the audio away (a call, voice input); rejects when the platform could not play it. */
  play(clip: C, epoch: number): Promise<'ended' | 'stopped'>
  stop(): void
  /** Calls `listener` with a reading's epoch when the platform took the audio away from it, even
   *  between two of its sentences: nothing more of that reading may play. */
  onInterrupted?(listener: (epoch: number) => void): () => void
}
