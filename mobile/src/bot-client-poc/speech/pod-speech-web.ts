// Reading aloud in a browser (the web preview): the speech worker straight from the page, and Web
// Audio. Browsers start an AudioContext only from a tap, so `unlock` runs inside the tap that turns
// hands-free on or plays a reply; later replies then play on their own.
import {
  createPodSpeechBridge,
  podSpeechReply,
  type PodSpeechBridgeClip
} from './pod-speech-bridge'
import type { PodSpeechPlayer } from './pod-speech-platform'
import {
  createPodSpeechSession,
  type PodSpeechMetric,
  type PodSpeechSession
} from './pod-speech-session'

export type PodSpeechWebClip = PodSpeechBridgeClip<Float32Array>

const isSamples = (audio: unknown, frames: number): audio is Float32Array =>
  audio instanceof Float32Array && audio.length === frames

async function wasmBytes(url: URL): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url.pathname}: ${response.status}`)
  }
  return response.arrayBuffer()
}

/** Web Audio, one sentence at a time; exported for its tests. */
export function podSpeechWebPlayer(): PodSpeechPlayer<PodSpeechWebClip> & { unlock(): void } {
  let context: AudioContext | null = null
  let current: { source: AudioBufferSourceNode; finish: (result: 'stopped') => void } | null = null
  const audio = () => {
    context ??= new AudioContext()
    return context
  }
  return {
    unlock() {
      void audio()
        .resume()
        .catch(() => {})
    },
    play(clip) {
      const output = audio()
      return new Promise((resolve, reject) => {
        const buffer = output.createBuffer(1, clip.frames, clip.sampleRate)
        buffer.getChannelData(0).set(clip.audio)
        const source = output.createBufferSource()
        source.buffer = buffer
        source.connect(output.destination)
        let done = false
        // A suspended context stops its clock, so the clip would never end: past its length the
        // source is stopped and cut off, and the reading fails rather than play late over the next.
        const fallback = setTimeout(
          () => finish(new Error('The audio output did not play the sentence')),
          buffer.duration * 1000 + 1500
        )
        const finish = (result: 'ended' | 'stopped' | Error) => {
          if (done) {
            return
          }
          done = true
          clearTimeout(fallback)
          source.onended = null
          if (result !== 'ended') {
            try {
              source.stop()
            } catch {
              // It never started, or already ended.
            }
          }
          source.disconnect()
          if (current?.source === source) {
            current = null
          }
          if (result instanceof Error) {
            reject(result)
          } else {
            resolve(result)
          }
        }
        source.onended = () => finish('ended')
        current = { source, finish }
        source.start()
      })
    },
    stop() {
      const playing = current
      current = null
      playing?.finish('stopped')
    }
  }
}

export function createPodSpeechWeb(
  options: {
    onMetric?: (metric: PodSpeechMetric) => void
    /** Each clip as it starts playing (the preview's audio check keeps them). */
    onClip?: (clip: PodSpeechWebClip) => void
  } = {}
): { session: PodSpeechSession; unlock: () => void } {
  let worker: Worker | null = null
  /** The generation `worker` was started as. */
  let awake = 0
  const discard = () => {
    worker?.terminate()
    worker = null
  }
  const bridge = createPodSpeechBridge<Float32Array>({
    wake(generation) {
      discard()
      const started = new Worker(new URL('./engine/pod-speech-worker.ts', import.meta.url), {
        type: 'module'
      })
      worker = started
      awake = generation
      started.onmessage = ({ data }: MessageEvent<unknown>) => {
        const reply = worker === started ? podSpeechReply(data, isSamples) : null
        if (reply) {
          bridge.receive(reply, generation)
        }
      }
      started.onerror = (event) => {
        event.preventDefault()
        if (worker === started) {
          discard()
          bridge.lost(event.message || 'The speech worker stopped', generation)
        }
      }
      void navigator.storage?.persist?.().catch(() => false)
      bridge.opened(generation)
    },
    discard,
    send(command) {
      const target = worker
      if (!target) {
        throw new Error('The speech worker is not running')
      }
      if (command.type !== 'prepare') {
        target.postMessage(command)
        return
      }
      // The same SIMD build the phone's engine page carries.
      void Promise.all([
        wasmBytes(
          new URL(
            '../../../node_modules/chibi-runtime/dist/tts/web/simd/chibi_tts_bg.wasm',
            import.meta.url
          )
        ),
        wasmBytes(
          new URL(
            '../../../node_modules/chibi-runtime/dist/yomi/web/simd/chibi_yomi_bg.wasm',
            import.meta.url
          )
        )
      ]).then(
        ([tts, yomi]) => target.postMessage({ type: 'prepare', wasm: { tts, yomi } }, [tts, yomi]),
        (error: unknown) => {
          if (worker === target) {
            bridge.receive({ type: 'failed', message: String(error) }, awake)
          }
        }
      )
    }
  })
  const player = podSpeechWebPlayer()
  const session = createPodSpeechSession({
    engine: bridge.engine,
    player: {
      play(clip, epoch) {
        options.onClip?.(clip)
        return player.play(clip, epoch)
      },
      stop: player.stop
    },
    onMetric: options.onMetric
  })
  return { session, unlock: player.unlock }
}
