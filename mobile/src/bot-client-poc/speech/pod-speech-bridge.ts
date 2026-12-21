// The app's side of the speech engine, wherever the engine runs (a Web Worker in the browser, a
// hidden WebView on the phone): requests go out as commands and come back as replies by id, a
// sentence of a cancelled epoch comes back as nothing at once, and an engine that went away (or
// stopped answering) fails what was waiting and is torn down, so the next request starts a new one.
// Each engine started is a generation: anything an older one still sends is dropped.
import type { PodSpeechClip, PodSpeechEngine, PodSpeechPrepared } from './pod-speech-platform'

export type PodSpeechCommand =
  | { type: 'prepare' }
  | { type: 'speak'; id: number; epoch: number; text: string }
  | { type: 'cancel'; epoch: number }

/** What the engine answers; `A` is the audio as the platform carries it. */
export type PodSpeechReply<A> =
  | { type: 'progress'; fraction: number | null }
  | { type: 'ready'; cached: boolean; bytes: number }
  | { type: 'failed'; message: string }
  | { type: 'audio'; id: number; epoch: number; sampleRate: number; frames: number; audio: A }
  | { type: 'empty' | 'dropped'; id: number; epoch: number }
  | { type: 'error'; id: number; epoch: number; message: string }

export type PodSpeechBridgeClip<A> = PodSpeechClip & { readonly audio: A }

/** chibi-tts speaks at 24 kHz, and nothing else is played. */
export const POD_SPEECH_SAMPLE_RATE = 24_000
/** A sentence is at most 90 characters, a few seconds of speech: a minute is far past any. */
export const POD_SPEECH_MAX_FRAMES = POD_SPEECH_SAMPLE_RATE * 60
/** The base64 of POD_SPEECH_MAX_FRAMES 16-bit samples. */
export const POD_SPEECH_MAX_BASE64 = Math.ceil((POD_SPEECH_MAX_FRAMES * 2) / 3) * 4
/** A page message longer than this is not one the engine sends; it is dropped before parsing. */
export const POD_SPEECH_MAX_MESSAGE = POD_SPEECH_MAX_BASE64 + 4096

/** The length of the base64 (with padding, no line breaks) that carries `frames` 16-bit samples. */
export function podSpeechBase64Length(frames: number): number {
  return Math.ceil((frames * 2) / 3) * 4
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** A reply as the engine sent it, checked field by field (the engine runs in another process, the
 *  WebView); null for anything that is not one. `isAudio` checks the audio against its frames. */
export function podSpeechReply<A>(
  value: unknown,
  isAudio: (audio: unknown, frames: number) => audio is A
): PodSpeechReply<A> | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const fields = new Map<string, unknown>(Object.entries(value))
  const id = fields.get('id')
  const epoch = fields.get('epoch')
  const message = fields.get('message')
  switch (fields.get('type')) {
    case 'progress': {
      const fraction = fields.get('fraction')
      return fraction === null || isNumber(fraction) ? { type: 'progress', fraction } : null
    }
    case 'ready': {
      const cached = fields.get('cached')
      const bytes = fields.get('bytes')
      return typeof cached === 'boolean' && isCount(bytes) ? { type: 'ready', cached, bytes } : null
    }
    case 'failed':
      return typeof message === 'string' ? { type: 'failed', message } : null
    case 'audio': {
      const sampleRate = fields.get('sampleRate')
      const frames = fields.get('frames')
      const audio = fields.get('audio')
      return isCount(id) &&
        isCount(epoch) &&
        sampleRate === POD_SPEECH_SAMPLE_RATE &&
        isCount(frames) &&
        frames > 0 &&
        frames <= POD_SPEECH_MAX_FRAMES &&
        isAudio(audio, frames)
        ? { type: 'audio', id, epoch, sampleRate, frames, audio }
        : null
    }
    case 'empty':
    case 'dropped': {
      const type = fields.get('type') === 'empty' ? 'empty' : 'dropped'
      return isCount(id) && isCount(epoch) ? { type, id, epoch } : null
    }
    case 'error':
      return isCount(id) && isCount(epoch) && typeof message === 'string'
        ? { type: 'error', id, epoch, message }
        : null
    default:
      return null
  }
}

/** A model on a slow connection: 10 MB at about 60 KB/s. */
const PREPARE_TIMEOUT_MS = 180_000
const SPEAK_TIMEOUT_MS = 30_000

type Waiting<T> = {
  resolve: (value: T) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export function createPodSpeechBridge<A>(options: {
  /** Hands a command to the engine; throwing counts as the engine being gone. */
  send: (command: PodSpeechCommand) => void
  /** Starts engine `generation`; it calls `opened(generation)` once it takes commands. */
  wake: (generation: number) => void
  /** Tears the engine down: it stopped answering. The next request wakes a new generation. */
  discard?: () => void
  prepareTimeoutMs?: number
  speakTimeoutMs?: number
}) {
  const prepareTimeoutMs = options.prepareTimeoutMs ?? PREPARE_TIMEOUT_MS
  const speakTimeoutMs = options.speakTimeoutMs ?? SPEAK_TIMEOUT_MS
  /** The engine started last; 0 before the first. */
  let generation = 0
  let open = false
  let waking = false
  let ready = false
  let nextId = 0
  let preparing:
    | (Waiting<PodSpeechPrepared> & {
        promise: Promise<PodSpeechPrepared>
        progress: (fraction: number | null) => void
      })
    | null = null
  const lostListeners = new Set<() => void>()
  const pending = new Map<number, Waiting<PodSpeechBridgeClip<A> | null> & { epoch: number }>()

  const send = (command: PodSpeechCommand): boolean => {
    try {
      options.send(command)
      return true
    } catch {
      lost()
      return false
    }
  }

  const failPreparing = (error: Error) => {
    const waiting = preparing
    preparing = null
    if (waiting) {
      clearTimeout(waiting.timer)
      waiting.reject(error)
    }
  }

  const settle = (id: number, outcome: PodSpeechBridgeClip<A> | null | Error) => {
    const waiting = pending.get(id)
    if (!waiting) {
      return
    }
    pending.delete(id)
    clearTimeout(waiting.timer)
    if (outcome instanceof Error) {
      waiting.reject(outcome)
    } else {
      waiting.resolve(outcome)
    }
  }

  /** The engine went away (its page died, a command could not reach it): fail what waits. A
   *  generation's own report counts only while it is the current one. */
  function lost(reason = 'The speech engine went away', from = generation): void {
    if (from !== generation) {
      return
    }
    const wasReady = ready
    // Whatever this generation still sends is now an older one's.
    generation += 1
    open = false
    waking = false
    ready = false
    failPreparing(new Error(reason))
    for (const id of pending.keys()) {
      settle(id, new Error(reason))
    }
    if (wasReady) {
      for (const listener of lostListeners) {
        listener()
      }
    }
  }

  /** The engine stopped answering: it is torn down and counted as lost. */
  const unresponsive = (reason: string) => {
    lost(reason)
    try {
      options.discard?.()
    } catch {
      // Already gone.
    }
  }

  const engine: PodSpeechEngine<PodSpeechBridgeClip<A>> = {
    prepare(progress) {
      if (ready) {
        return Promise.resolve({ cached: true, bytes: 0 })
      }
      if (preparing) {
        preparing.progress = progress
        return preparing.promise
      }
      let resolve!: (value: PodSpeechPrepared) => void
      let reject!: (error: Error) => void
      const promise = new Promise<PodSpeechPrepared>((yes, no) => {
        resolve = yes
        reject = no
      })
      preparing = {
        promise,
        resolve,
        reject,
        progress,
        timer: setTimeout(
          () => unresponsive('The speech model took too long to load'),
          prepareTimeoutMs
        )
      }
      if (open) {
        send({ type: 'prepare' })
      } else if (!waking) {
        waking = true
        generation += 1
        const mine = generation
        try {
          options.wake(mine)
        } catch (error) {
          lost(error instanceof Error ? error.message : String(error), mine)
        }
      }
      return promise
    },
    synthesize(text, epoch) {
      if (!ready) {
        return Promise.reject(new Error('The speech model is not ready'))
      }
      const id = ++nextId
      return new Promise((resolve, reject) => {
        pending.set(id, {
          resolve,
          reject,
          epoch,
          timer: setTimeout(() => unresponsive('The speech engine did not answer'), speakTimeoutMs)
        })
        send({ type: 'speak', id, epoch, text })
      })
    },
    onLost(listener) {
      lostListeners.add(listener)
      return () => {
        lostListeners.delete(listener)
      }
    },
    cancel(epoch) {
      for (const [id, waiting] of pending) {
        if (waiting.epoch < epoch) {
          settle(id, null)
        }
      }
      if (open) {
        send({ type: 'cancel', epoch })
      }
    }
  }

  /** A sentence's answer, taken only from the epoch it was asked for. */
  const answer = (id: number, epoch: number, outcome: PodSpeechBridgeClip<A> | null | Error) => {
    if (pending.get(id)?.epoch === epoch) {
      settle(id, outcome)
    }
  }

  return {
    engine,
    /** Engine `from` takes commands now: a waiting prepare goes out. */
    opened(from: number): void {
      if (from !== generation || !waking) {
        return
      }
      open = true
      waking = false
      if (preparing) {
        send({ type: 'prepare' })
      }
    },
    /** A reply from engine `from`; an older generation's is dropped. */
    receive(reply: PodSpeechReply<A>, from: number): void {
      if (from !== generation || !open) {
        return
      }
      switch (reply.type) {
        case 'progress':
          preparing?.progress(reply.fraction)
          return
        case 'ready': {
          const waiting = preparing
          if (!waiting) {
            return
          }
          ready = true
          preparing = null
          clearTimeout(waiting.timer)
          waiting.resolve({ cached: reply.cached, bytes: reply.bytes })
          return
        }
        case 'failed':
          failPreparing(new Error(reply.message))
          return
        case 'audio':
          answer(reply.id, reply.epoch, {
            sampleRate: reply.sampleRate,
            frames: reply.frames,
            audio: reply.audio
          })
          return
        case 'empty':
        case 'dropped':
          answer(reply.id, reply.epoch, null)
          return
        case 'error':
          answer(reply.id, reply.epoch, new Error(reply.message))
      }
    },
    lost
  }
}
