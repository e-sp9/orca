// Sabo's hidden speech page, in a WebView whose origin is https://sabo-speech.invalid (a secure
// origin, so Cache Storage keeps the model across restarts). It starts the speech worker from the
// code the page carries, hands it the WebAssembly, and carries messages between the worker and the
// app. Audio goes back as 16-bit PCM in base64, the form Android's audio track plays.
import { POD_SPEECH_MAX_FRAMES, POD_SPEECH_SAMPLE_RATE } from '../pod-speech-bridge'

type Boot = { generation: number; worker: string; tts: string; yomi: string }

declare global {
  interface Window {
    /** Put on the page by build-pod-speech-engine.cjs; checked by bootOf before use. */
    __podSpeechBoot?: unknown
    /** Called by the app's injected scripts with one command as JSON. */
    podSpeech?: (command: string) => void
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

/** What the build put on the page (`window.__podSpeechBoot`), checked before it is used. */
function bootOf(value: unknown): Boot | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const fields = new Map<string, unknown>(Object.entries(value))
  const generation = fields.get('generation')
  const worker = fields.get('worker')
  const tts = fields.get('tts')
  const yomi = fields.get('yomi')
  return typeof generation === 'number' &&
    typeof worker === 'string' &&
    typeof tts === 'string' &&
    typeof yomi === 'string'
    ? { generation, worker, tts, yomi }
    : null
}

const boot = bootOf(window.__podSpeechBoot)

function post(message: Record<string, unknown>): void {
  window.ReactNativeWebView?.postMessage(
    JSON.stringify({ ...message, generation: boot?.generation })
  )
}

function bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    out[index] = binary.charCodeAt(index)
  }
  return out
}

function pcm16(samples: Float32Array): string {
  const out = new Uint8Array(samples.length * 2)
  const view = new DataView(out.buffer)
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0))
    view.setInt16(index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  let binary = ''
  for (let at = 0; at < out.length; at += 0x8000) {
    binary += String.fromCharCode(...out.subarray(at, at + 0x8000))
  }
  return btoa(binary)
}

if (boot) {
  const worker = new Worker(
    URL.createObjectURL(new Blob([boot.worker], { type: 'text/javascript' }))
  )
  worker.onmessage = ({ data }: MessageEvent<Record<string, unknown>>) => {
    if (data.type !== 'audio') {
      post(data)
      return
    }
    // Checked before it is converted: the app takes no more than a minute of 24 kHz audio.
    const samples = data.audio
    if (
      samples instanceof Float32Array &&
      samples.length > 0 &&
      samples.length <= POD_SPEECH_MAX_FRAMES &&
      data.frames === samples.length &&
      data.sampleRate === POD_SPEECH_SAMPLE_RATE
    ) {
      post({ ...data, audio: pcm16(samples) })
    } else {
      post({ type: 'error', id: data.id, epoch: data.epoch, message: 'Unplayable audio' })
    }
  }
  worker.onerror = (event) => {
    event.preventDefault()
    post({ type: 'lost', message: event.message || 'The speech worker stopped' })
  }
  const podSpeech = (line: string) => {
    const command: unknown = JSON.parse(line)
    if (
      typeof command === 'object' &&
      command !== null &&
      'type' in command &&
      command.type === 'prepare'
    ) {
      worker.postMessage({
        type: 'prepare',
        wasm: { tts: bytes(boot.tts), yomi: bytes(boot.yomi) }
      })
    } else {
      worker.postMessage(command)
    }
  }
  window.podSpeech = podSpeech
  void navigator.storage?.persist?.().catch(() => false)
  post({ type: 'hello' })
}
