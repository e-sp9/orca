// The app's side of the speech engine, wherever the engine runs (a Web Worker in the browser, a
// hidden WebView on the phone): requests go out as commands and come back as replies by id, a
// sentence of a cancelled epoch comes back as nothing at once, and an engine that went away fails
// what was waiting so the next request starts it again.
import type { PodSpeechClip, PodSpeechEngine, PodSpeechPrepared } from './pod-speech-session'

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

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** A reply as the engine sent it, checked field by field (the engine runs in another process, the
 *  WebView); null for anything that is not one. */
export function podSpeechReply<A>(
  value: unknown,
  isAudio: (audio: unknown) => audio is A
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
      return typeof cached === 'boolean' && isNumber(bytes)
        ? { type: 'ready', cached, bytes }
        : null
    }
    case 'failed':
      return typeof message === 'string' ? { type: 'failed', message } : null
    case 'audio': {
      const sampleRate = fields.get('sampleRate')
      const frames = fields.get('frames')
      const audio = fields.get('audio')
      return isNumber(id) &&
        isNumber(epoch) &&
        isNumber(sampleRate) &&
        isNumber(frames) &&
        isAudio(audio)
        ? { type: 'audio', id, epoch, sampleRate, frames, audio }
        : null
    }
    case 'empty':
    case 'dropped': {
      const type = fields.get('type') === 'empty' ? 'empty' : 'dropped'
      return isNumber(id) && isNumber(epoch) ? { type, id, epoch } : null
    }
    case 'error':
      return isNumber(id) && isNumber(epoch) && typeof message === 'string'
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
  /** Starts the engine; it calls `opened` once it takes commands. */
  wake: () => void
  prepareTimeoutMs?: number
  speakTimeoutMs?: number
}) {
  const prepareTimeoutMs = options.prepareTimeoutMs ?? PREPARE_TIMEOUT_MS
  const speakTimeoutMs = options.speakTimeoutMs ?? SPEAK_TIMEOUT_MS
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

  /** The engine went away (its page died, a command could not reach it): fail what waits. */
  function lost(reason = 'The speech engine went away'): void {
    const wasReady = ready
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
          () => failPreparing(new Error('The speech model took too long to load')),
          prepareTimeoutMs
        )
      }
      if (open) {
        send({ type: 'prepare' })
      } else if (!waking) {
        waking = true
        try {
          options.wake()
        } catch (error) {
          lost(error instanceof Error ? error.message : String(error))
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
          timer: setTimeout(() => {
            settle(id, new Error('The speech engine did not answer'))
          }, speakTimeoutMs)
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

  return {
    engine,
    /** The engine takes commands now: a waiting prepare goes out. */
    opened(): void {
      open = true
      waking = false
      if (preparing) {
        send({ type: 'prepare' })
      }
    },
    receive(reply: PodSpeechReply<A>): void {
      switch (reply.type) {
        case 'progress':
          preparing?.progress(reply.fraction)
          return
        case 'ready': {
          ready = true
          const waiting = preparing
          preparing = null
          if (waiting) {
            clearTimeout(waiting.timer)
            waiting.resolve({ cached: reply.cached, bytes: reply.bytes })
          }
          return
        }
        case 'failed':
          failPreparing(new Error(reply.message))
          return
        case 'audio':
          settle(reply.id, {
            sampleRate: reply.sampleRate,
            frames: reply.frames,
            audio: reply.audio
          })
          return
        case 'empty':
        case 'dropped':
          settle(reply.id, null)
          return
        case 'error':
          settle(reply.id, new Error(reply.message))
      }
    },
    lost
  }
}
