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
  /** 'stopped' when `stop` cut it short or the platform took the audio away (a call, voice input);
   *  rejects when the platform could not play it. */
  play(clip: C): Promise<'ended' | 'stopped'>
  stop(): void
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
  | { kind: 'first-audio'; ms: number; cold: boolean; key: string }

export type PodSpeechSession = {
  getState(): PodSpeechState
  subscribe(listener: () => void): () => void
  /** On: prepares the model (downloading it the first time) and reads new replies from then on. */
  setHandsfree(on: boolean): void
  /** `manual` stops whatever is being read and reads this; `auto` (hands-free only) waits its turn. */
  speak(key: string, text: string, source: PodSpeechSource): void
  /** Stops now: the sentence playing, the ones synthesized ahead and the replies waiting. */
  stop(): void
  /** Prepares the model again after a failure, then reads what failed when it was a tap. */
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
  let queue: { key: string; text: string }[] = []
  let preparing: Promise<boolean> | null = null
  let failed: { key: string; text: string } | null = null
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
  const cancel = (): number => {
    epoch += 1
    queue = []
    player.stop()
    engine.cancel(epoch)
    if (state.current) {
      set({ current: null })
    }
    return epoch
  }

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
    const sentences = podSpeechSentences(podSpeechText(text))
    if (sentences.length === 0) {
      next(mine)
      return
    }
    set({ current: { key, source, playing: false } })
    const started = now()
    const cold = state.model !== 'ready'
    void (async () => {
      const ready = await prepare()
      if (mine !== epoch) {
        return
      }
      if (!ready) {
        failed = source === 'manual' ? { key, text } : null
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
        failed = { key, text }
        cancel()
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
        if (!state.current?.playing) {
          set({ current: { key, source, playing: true } })
          options.onMetric?.({ kind: 'first-audio', ms: now() - started, cold, key })
        }
        const played = await player.play(result.clip).catch(() => 'failed' as const)
        if (mine !== epoch) {
          return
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
    speak(key, text, source) {
      if (source === 'manual') {
        failed = null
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
      const again = failed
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
      cancel()
      disposed = true
      listeners.clear()
    }
  }
}
