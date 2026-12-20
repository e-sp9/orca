// Reading aloud in a browser (the web preview): the speech worker straight from the page, and Web
// Audio. Browsers start an AudioContext only from a tap, so `unlock` runs inside the tap that turns
// hands-free on or plays a reply; later replies then play on their own.
import {
  createPodSpeechBridge,
  type PodSpeechBridgeClip,
  type PodSpeechReply
} from './pod-speech-bridge'
import {
  createPodSpeechSession,
  type PodSpeechMetric,
  type PodSpeechPlayer,
  type PodSpeechSession
} from './pod-speech-session'

export type PodSpeechWebClip = PodSpeechBridgeClip<Float32Array>

async function wasmBytes(url: URL): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url.pathname}: ${response.status}`)
  }
  return response.arrayBuffer()
}

function createWebPlayer(): PodSpeechPlayer<PodSpeechWebClip> & { unlock(): void } {
  let context: AudioContext | null = null
  let current: {
    source: AudioBufferSourceNode
    finish: (result: 'ended' | 'stopped') => void
  } | null = null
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
      return new Promise((resolve) => {
        const buffer = output.createBuffer(1, clip.frames, clip.sampleRate)
        buffer.getChannelData(0).set(clip.audio)
        const source = output.createBufferSource()
        source.buffer = buffer
        source.connect(output.destination)
        let done = false
        // A context the browser kept suspended never ends the clip; its length ends it instead.
        const fallback = setTimeout(() => finish('ended'), buffer.duration * 1000 + 1500)
        const finish = (result: 'ended' | 'stopped') => {
          if (done) {
            return
          }
          done = true
          clearTimeout(fallback)
          if (current?.source === source) {
            current = null
          }
          resolve(result)
        }
        source.onended = () => finish('ended')
        current = { source, finish }
        source.start()
      })
    },
    stop() {
      const playing = current
      current = null
      if (playing) {
        playing.source.onended = null
        try {
          playing.source.stop()
        } catch {
          // Already ended.
        }
        playing.finish('stopped')
      }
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
  const bridge = createPodSpeechBridge<Float32Array>({
    wake() {
      worker = new Worker(new URL('./engine/pod-speech-worker.ts', import.meta.url), {
        type: 'module'
      })
      worker.onmessage = ({ data }: MessageEvent<PodSpeechReply<Float32Array>>) => {
        bridge.receive(data)
      }
      worker.onerror = (event) => {
        event.preventDefault()
        worker?.terminate()
        worker = null
        bridge.lost(event.message || 'The speech worker stopped')
      }
      void navigator.storage?.persist?.().catch(() => false)
      bridge.opened()
    },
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
        (error: unknown) => bridge.receive({ type: 'failed', message: String(error) })
      )
    }
  })
  const player = createWebPlayer()
  const session = createPodSpeechSession({
    engine: bridge.engine,
    player: {
      play(clip) {
        options.onClip?.(clip)
        return player.play(clip)
      },
      stop: player.stop
    },
    onMetric: options.onMetric
  })
  return { session, unlock: player.unlock }
}
