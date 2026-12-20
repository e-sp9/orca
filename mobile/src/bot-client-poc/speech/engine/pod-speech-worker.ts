// The speech model in a Web Worker, off the page's thread: chibi-yomi reads each sentence and
// chibi-tts speaks it (chibi-runtime, Apache-2.0). The same worker runs in the web preview (bundled
// by Vite) and in Sabo's hidden WebView (bundled by esbuild into the engine page). Its host hands it
// the WebAssembly, so neither bundler has to resolve chibi-runtime's own `new URL(…wasm)`. The
// model files come from Hugging Face at the revision the package pins, checked by size and SHA-256,
// and stay in Cache Storage, so a later start downloads nothing.
import { fetchModel, fetchText, place, resolve } from 'chibi-runtime'
import { limitPeak, Speaker } from 'chibi-runtime/tts'
import initTts, * as tts from '../../../../node_modules/chibi-runtime/dist/tts/web/simd/chibi_tts.js'
import initYomi, * as yomi from '../../../../node_modules/chibi-runtime/dist/yomi/web/simd/chibi_yomi.js'
import { createPodSpeechDownload } from './pod-speech-download'

/** The calmer of chibi-tts's two voices. */
const VOICE = 'mio'
const FILES = ['chibi-tts', 'chibi-yomi', 'chibi-yomi:words'] as const

type Command =
  | { type: 'prepare'; wasm: { tts: BufferSource; yomi: BufferSource } }
  | { type: 'speak'; id: number; epoch: number; text: string }
  | { type: 'cancel'; epoch: number }

let speaker: Speaker<yomi.Reader> | null = null
let preparing: Promise<void> | null = null
/** Sentences of an epoch below this were cancelled. */
let floor = 0
const queue: { id: number; epoch: number; text: string }[] = []
let pumping = false

function failure(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function prepare(wasm: { tts: BufferSource; yomi: BufferSource }): Promise<void> {
  if (speaker) {
    self.postMessage({ type: 'ready', cached: true, bytes: 0 })
    return
  }
  const files = Object.fromEntries(FILES.map((name) => [name, resolve(name).file]))
  const download = createPodSpeechDownload(files, (fraction) =>
    self.postMessage({ type: 'progress', fraction })
  )
  await Promise.all([
    initTts({ module_or_path: wasm.tts }),
    initYomi({ module_or_path: wasm.yomi })
  ])
  // chibi-runtime fetches only what Cache Storage lacks; each request it makes is a download.
  const fetchFromNetwork = globalThis.fetch
  globalThis.fetch = (input, init) => {
    download.fetched(input instanceof Request ? input.url : String(input))
    return fetchFromNetwork(input, init)
  }
  const [voiceModel, readerModel, words] = await Promise.all([
    fetchModel('chibi-tts', { progress: download.progress('chibi-tts') }),
    fetchModel('chibi-yomi', { progress: download.progress('chibi-yomi') }),
    fetchText('chibi-yomi:words', { progress: download.progress('chibi-yomi:words') })
  ]).finally(() => {
    globalThis.fetch = fetchFromNetwork
  })
  place(yomi, readerModel)
  const reader = yomi.Reader.from_reserved()
  reader.set_dictionary(words)
  place(tts, voiceModel)
  speaker = new Speaker(tts.Synthesizer.from_reserved(), reader)
  self.postMessage({ type: 'ready', ...download.summary() })
}

function speak(item: { id: number; epoch: number; text: string }): void {
  const reply = { id: item.id, epoch: item.epoch }
  try {
    const voice = speaker
    if (!voice) {
      throw new Error('The speech model is not loaded')
    }
    const chunks = voice
      .utterances(item.text)
      .map((utterance) => voice.synthesize(utterance, { voice: VOICE }))
    const frames = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    if (frames === 0) {
      self.postMessage({ type: 'empty', ...reply })
      return
    }
    const audio = new Float32Array(frames)
    let offset = 0
    for (const chunk of chunks) {
      audio.set(chunk, offset)
      offset += chunk.length
    }
    limitPeak(audio)
    self.postMessage(
      { type: 'audio', ...reply, sampleRate: voice.sampleRate, frames, audio },
      { transfer: [audio.buffer] }
    )
  } catch (error) {
    self.postMessage({ type: 'error', ...reply, message: failure(error) })
  }
}

/** One sentence per turn of the event loop, so a cancel between two sentences is seen in time. */
function pump(): void {
  if (pumping) {
    return
  }
  pumping = true
  setTimeout(() => {
    pumping = false
    const item = queue.shift()
    if (!item) {
      return
    }
    if (item.epoch < floor) {
      self.postMessage({ type: 'dropped', id: item.id, epoch: item.epoch })
    } else {
      speak(item)
    }
    if (queue.length > 0) {
      pump()
    }
  }, 0)
}

self.onmessage = ({ data }: MessageEvent<Command>) => {
  switch (data.type) {
    case 'prepare':
      preparing ??= prepare(data.wasm)
        .catch((error: unknown) => {
          self.postMessage({ type: 'failed', message: failure(error) })
        })
        .finally(() => {
          preparing = null
        })
      return
    case 'speak':
      queue.push({ id: data.id, epoch: data.epoch, text: data.text })
      pump()
      return
    case 'cancel':
      floor = Math.max(floor, data.epoch)
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        const item = queue[index]
        if (item && item.epoch < floor) {
          queue.splice(index, 1)
          self.postMessage({ type: 'dropped', id: item.id, epoch: item.epoch })
        }
      }
  }
}
