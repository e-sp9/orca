// Reading replies aloud, one at a time: each reply's sentences are synthesized a few ahead of the one
// playing, and every stop moves the epoch on, so a sentence finished for an older epoch is dropped
// wherever it is (in the engine's queue, on its way back, or about to play). The engine and the
// player are the platform's (a Web Worker and Web Audio in the browser; a hidden WebView and the
// Android audio track on the phone); everything here is the same on both and unit-tested.
import { speechJa } from '../locales/pod-speech-ja'
import { podSpeechSentences } from './pod-speech-sentences'
import { podSpeechText } from './pod-speech-text'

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

export type PodSpeechSource = 'auto' | 'manual'

export type PodSpeechState = {
  /** New replies in the open chat are read as they arrive. */
  handsfree: boolean
  model: 'cold' | 'preparing' | 'ready' | 'failed'
  /** The fraction downloaded while preparing; null when unknown. */
  progress: number | null
  /** What is being read: waiting on its first sentence until `playing`. */
  current: { key: string; source: PodSpeechSource; playing: boolean } | null
  /** Why the model or a reading failed, until retried or dismissed. */
  failure: string | null
}

export type PodSpeechMetric =
  | { kind: 'prepared'; ms: number; cached: boolean; bytes: number }
  /** From the request to read a reply (before its text is cut into sentences) to handing its first
   *  sentence to the player; sent only once that sentence played to its end, so a sentence the
   *  platform kept silent (no audio focus) is never counted. When the sound itself began is the
   *  player's to tell. */
  | { kind: 'first-play'; ms: number; cold: boolean; key: string }

export type PodSpeechSession = {
  getState(): PodSpeechState
  subscribe(listener: () => void): () => void
  /** On: prepares the model (downloading it the first time) and reads new replies from then on. */
  setHandsfree(on: boolean): void
  /** The chat on screen, null while none is. Another one stops what is being read and forgets a
   *  failure, so a retry never reads another chat's reply. */
  setChat(chatId: string | null): void
  /** `manual` stops whatever is being read and reads this; `auto` (hands-free only) waits its turn. */
  speak(key: string, text: string, source: PodSpeechSource): void
  /** Stops now: the sentence playing, the ones synthesized ahead and the replies waiting. */
  stop(): void
  /** Prepares the model again after a failure, then reads what failed when it was a tap in this
   *  chat. */
  retry(): void
  /** Hides the failure; hands-free turns off, since it can't read without the model. */
  dismissFailure(): void
  dispose(): void
}

const QUEUE_LIMIT = 5
const LOOKAHEAD = 2

type Outcome<C> = { clip: C | null } | { error: unknown }

export function createPodSpeechSession<C extends PodSpeechClip>(options: {
  engine: PodSpeechEngine<C>
  player: PodSpeechPlayer<C>
  /** Sentences synthesized ahead of the one playing. */
  lookahead?: number
  now?: () => number
  onMetric?: (metric: PodSpeechMetric) => void
}): PodSpeechSession {
  const { engine, player } = options
  const lookahead = Math.max(1, options.lookahead ?? LOOKAHEAD)
  const now = options.now ?? (() => Date.now())
  const listeners = new Set<() => void>()
  let state: PodSpeechState = {
    handsfree: false,
    model: 'cold',
    progress: null,
    current: null,
    failure: null
  }
  let epoch = 0
  let chat: string | null = null
  let queue: { key: string; text: string }[] = []
  let preparing: Promise<boolean> | null = null
  /** The reading a retry starts again, in the chat it failed in. */
  let failed: { key: string; text: string; chat: string | null } | null = null
  let disposed = false

  const set = (patch: Partial<PodSpeechState>) => {
    if (disposed) {
      return
    }
    state = { ...state, ...patch }
    for (const listener of listeners) {
      listener()
    }
  }

  const prepare = (): Promise<boolean> => {
    if (state.model === 'ready') {
      return Promise.resolve(true)
    }
    if (!preparing) {
      const started = now()
      set({ model: 'preparing', progress: null, failure: null })
      preparing = engine
        .prepare((fraction) => {
          if (state.model === 'preparing') {
            set({ progress: fraction === null ? null : Math.min(1, Math.max(0, fraction)) })
          }
        })
        .then(
          (prepared) => {
            preparing = null
            set({ model: 'ready', progress: null })
            options.onMetric?.({ kind: 'prepared', ms: now() - started, ...prepared })
            return true
          },
          () => {
            preparing = null
            set({ model: 'failed', progress: null, failure: speechJa.failedModel })
            return false
          }
        )
    }
    return preparing
  }

  // A model whose engine went away (its page was killed in the background) starts again on the
  // next reading, quietly; a reading cut short by it shows its own failure.
  const unsubscribeLost = engine.onLost?.(() => {
    if (state.model === 'ready') {
      set({ model: 'cold' })
    }
  })

  /** Moves the epoch on: nothing started before plays from here. */
  function cancel(): number {
    epoch += 1
    queue = []
    player.stop()
    engine.cancel(epoch)
    if (state.current) {
      set({ current: null })
    }
    return epoch
  }

  // The platform took the audio away (a call, voice input): the whole reading stops, the sentences
  // synthesized ahead and the replies waiting included.
  const unsubscribeInterrupted = player.onInterrupted?.((lost) => {
    if (lost === epoch) {
      cancel()
    }
  })

  const next = (mine: number) => {
    if (mine !== epoch) {
      return
    }
    const waiting = queue.shift()
    if (waiting) {
      run(waiting.key, waiting.text, 'auto', mine)
    }
  }

  const run = (key: string, text: string, source: PodSpeechSource, mine: number) => {
    const started = now()
    const sentences = podSpeechSentences(podSpeechText(text))
    if (sentences.length === 0) {
      next(mine)
      return
    }
    // A new reading replaces an earlier one's failure: its bar shows this reading and its stop.
    failed = null
    set({ current: { key, source, playing: false }, failure: null })
    const cold = state.model !== 'ready'
    const at = chat
    void (async () => {
      const ready = await prepare()
      if (mine !== epoch) {
        return
      }
      if (!ready) {
        failed = source === 'manual' ? { key, text, chat: at } : null
        queue = []
        set({ current: null })
        return
      }
      let index = 0
      const ahead: Promise<Outcome<C>>[] = []
      const fill = () => {
        while (ahead.length < lookahead && index < sentences.length) {
          ahead.push(
            engine.synthesize(sentences[index++] ?? '', mine).then(
              (clip) => ({ clip }),
              (error: unknown) => ({ error })
            )
          )
        }
      }
      /** A sentence that failed to synthesize may mean the engine is gone: prepare it again. */
      const fail = (engineLost: boolean) => {
        cancel()
        failed = { key, text, chat: at }
        set({ model: engineLost ? 'cold' : state.model, failure: speechJa.failedSpeech })
      }
      fill()
      for (let outcome = ahead.shift(); outcome; outcome = ahead.shift()) {
        const result = await outcome
        if (mine !== epoch) {
          return
        }
        if ('error' in result) {
          fail(true)
          return
        }
        fill()
        if (!result.clip) {
          continue
        }
        const first = !state.current?.playing
        if (first) {
          set({ current: { key, source, playing: true } })
        }
        const handed = now() - started
        const played = await player.play(result.clip, mine).catch(() => 'failed' as const)
        if (mine !== epoch) {
          return
        }
        if (first && played === 'ended') {
          options.onMetric?.({ kind: 'first-play', ms: handed, cold, key })
        }
        if (played !== 'ended') {
          if (played === 'failed') {
            fail(false)
          } else {
            cancel()
          }
          return
        }
      }
      set({ current: null })
      next(mine)
    })()
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setHandsfree(on) {
      if (on === state.handsfree) {
        return
      }
      if (on) {
        set({ handsfree: true, failure: state.model === 'failed' ? null : state.failure })
        void prepare()
        return
      }
      cancel()
      failed = null
      // Off, a model that failed to download has nothing left to wait for.
      set(
        state.model === 'failed'
          ? { handsfree: false, model: 'cold', failure: null }
          : { handsfree: false }
      )
    },
    setChat(next) {
      if (next === chat) {
        return
      }
      chat = next
      cancel()
      failed = null
      // A failed download is tried again by the next reading (hands-free stays as it was).
      set({ failure: null, model: state.model === 'failed' ? 'cold' : state.model })
    },
    speak(key, text, source) {
      if (source === 'manual') {
        run(key, text, source, cancel())
        return
      }
      if (!state.handsfree || state.model === 'failed') {
        return
      }
      if (state.current) {
        if (state.current.key !== key && !queue.some((each) => each.key === key)) {
          queue = [...queue, { key, text }].slice(-QUEUE_LIMIT)
        }
        return
      }
      run(key, text, source, epoch)
    },
    stop() {
      cancel()
    },
    retry() {
      const again = failed?.chat === chat ? failed : null
      failed = null
      set({ failure: null })
      if (again) {
        run(again.key, again.text, 'manual', cancel())
      } else {
        void prepare()
      }
    },
    dismissFailure() {
      failed = null
      cancel()
      set({
        failure: null,
        handsfree: false,
        model: state.model === 'failed' ? 'cold' : state.model
      })
    },
    dispose() {
      unsubscribeLost?.()
      unsubscribeInterrupted?.()
      cancel()
      disposed = true
      listeners.clear()
    }
  }
}
