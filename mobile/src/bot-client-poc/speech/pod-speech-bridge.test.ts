import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPodSpeechBridge,
  POD_SPEECH_MAX_FRAMES,
  podSpeechBase64Length,
  podSpeechReply,
  type PodSpeechCommand,
  type PodSpeechReply
} from './pod-speech-bridge'
import { createPodSpeechDownload } from './engine/pod-speech-download'

/** An engine that answers only when the test says so; every wake is a new generation. */
function harness(options: { failSend?: boolean } = {}) {
  const sent: PodSpeechCommand[] = []
  const wakes: number[] = []
  let discards = 0
  const bridge = createPodSpeechBridge<string>({
    send(command) {
      if (options.failSend) {
        throw new Error('page gone')
      }
      sent.push(command)
    },
    wake(generation) {
      wakes.push(generation)
    },
    discard() {
      discards += 1
    },
    prepareTimeoutMs: 1000,
    speakTimeoutMs: 500
  })
  const current = () => wakes.at(-1) ?? 0
  return {
    bridge,
    sent,
    wakes: () => wakes.length,
    discards: () => discards,
    /** The engine woken last says hello. */
    open: (from = current()) => bridge.opened(from),
    /** The engine woken last (or `from`) answers. */
    receive: (reply: PodSpeechReply<string>, from = current()) => bridge.receive(reply, from),
    current
  }
}

const settled = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ value }),
    (error: Error) => ({ error: error.message })
  )

/** Four 16-bit samples in base64. */
const FOUR = 'AAAAAAAAAAA='

afterEach(() => {
  vi.useRealTimers()
})

describe('createPodSpeechBridge', () => {
  it('wakes the engine once and prepares it when it opens', async () => {
    const h = harness()
    const progress: (number | null)[] = []
    const first = h.bridge.engine.prepare((fraction) => progress.push(fraction))
    const second = h.bridge.engine.prepare((fraction) => progress.push(fraction))
    expect(h.wakes()).toBe(1)
    expect(h.sent).toEqual([])
    h.open()
    expect(h.sent).toEqual([{ type: 'prepare' }])
    h.receive({ type: 'progress', fraction: 0.5 })
    h.receive({ type: 'ready', cached: false, bytes: 10_059_030 })
    expect(await first).toEqual({ cached: false, bytes: 10_059_030 })
    expect(await second).toEqual({ cached: false, bytes: 10_059_030 })
    expect(progress).toEqual([0.5])
    expect(await h.bridge.engine.prepare(() => {})).toEqual({ cached: true, bytes: 0 })
    expect(h.sent).toHaveLength(1)
  })

  it('prepares again after a failed download, on the engine already open', async () => {
    const h = harness()
    const failed = settled(h.bridge.engine.prepare(() => {}))
    h.open()
    h.receive({ type: 'failed', message: 'Failed to fetch' })
    expect(await failed).toEqual({ error: 'Failed to fetch' })
    const again = h.bridge.engine.prepare(() => {})
    expect(h.sent).toEqual([{ type: 'prepare' }, { type: 'prepare' }])
    expect(h.wakes()).toBe(1)
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    expect(await again).toEqual({ cached: true, bytes: 0 })
  })

  it('answers a cancelled sentence with nothing at once and ignores its late audio', async () => {
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.open()
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const old = h.bridge.engine.synthesize('古い文です。', 1)
    const current = h.bridge.engine.synthesize('新しい文です。', 2)
    h.bridge.engine.cancel(2)
    expect(await old).toBeNull()
    h.receive({ type: 'audio', id: 1, epoch: 1, sampleRate: 24000, frames: 4, audio: FOUR })
    h.receive({ type: 'audio', id: 2, epoch: 2, sampleRate: 24000, frames: 4, audio: FOUR })
    expect(await current).toEqual({ sampleRate: 24000, frames: 4, audio: FOUR })
    expect(h.sent.at(-1)).toEqual({ type: 'cancel', epoch: 2 })
  })

  it("takes a sentence's answer only from the epoch it was asked for", async () => {
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.open()
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const asked = settled(h.bridge.engine.synthesize('一文です。', 3))
    h.receive({ type: 'audio', id: 1, epoch: 2, sampleRate: 24000, frames: 4, audio: FOUR })
    h.receive({ type: 'error', id: 1, epoch: 4, message: 'wrong epoch' })
    h.receive({ type: 'audio', id: 1, epoch: 3, sampleRate: 24000, frames: 4, audio: FOUR })
    expect(await asked).toEqual({ value: { sampleRate: 24000, frames: 4, audio: FOUR } })
  })

  it('fails everything waiting when the engine goes away, and wakes it again', async () => {
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.open()
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const speaking = settled(h.bridge.engine.synthesize('一文です。', 1))
    const lost: string[] = []
    h.bridge.engine.onLost?.(() => lost.push('lost'))
    const gone = h.current()
    h.bridge.lost('render process gone', gone)
    h.bridge.lost('render process gone', gone)
    expect(lost).toEqual(['lost'])
    expect(await speaking).toEqual({ error: 'render process gone' })
    expect(await settled(h.bridge.engine.synthesize('一文です。', 1))).toEqual({
      error: 'The speech model is not ready'
    })
    void h.bridge.engine.prepare(() => {})
    expect(h.wakes()).toBe(2)
  })

  it('tears down an engine that never says hello, and starts a new one on the next try', async () => {
    vi.useFakeTimers()
    const h = harness()
    const first = settled(h.bridge.engine.prepare(() => {}))
    vi.advanceTimersByTime(1000)
    expect(await first).toEqual({ error: 'The speech model took too long to load' })
    expect(h.discards()).toBe(1)
    const stale = h.current()
    const second = h.bridge.engine.prepare(() => {})
    expect(h.wakes()).toBe(2)
    // The first page says hello and ready at last: neither counts.
    h.open(stale)
    h.receive({ type: 'ready', cached: true, bytes: 0 }, stale)
    expect(h.sent).toEqual([])
    h.open()
    expect(h.sent).toEqual([{ type: 'prepare' }])
    h.receive({ type: 'ready', cached: false, bytes: 7 })
    expect(await second).toEqual({ cached: false, bytes: 7 })
  })

  it('tears down an engine that stops answering mid-reading, and never takes its late audio', async () => {
    vi.useFakeTimers()
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.open()
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const lost: string[] = []
    h.bridge.engine.onLost?.(() => lost.push('lost'))
    const stale = h.current()
    const speaking = settled(h.bridge.engine.synthesize('一文です。', 1))
    vi.advanceTimersByTime(500)
    expect(await speaking).toEqual({ error: 'The speech engine did not answer' })
    expect(lost).toEqual(['lost'])
    expect(h.discards()).toBe(1)
    const again = h.bridge.engine.prepare(() => {})
    expect(h.wakes()).toBe(2)
    h.receive({ type: 'ready', cached: true, bytes: 0 }, stale)
    h.receive({ type: 'audio', id: 1, epoch: 1, sampleRate: 24000, frames: 4, audio: FOUR }, stale)
    h.open()
    h.receive({ type: 'ready', cached: true, bytes: 0 })
    expect(await again).toEqual({ cached: true, bytes: 0 })
    expect(h.sent.filter((each) => each.type === 'prepare')).toHaveLength(2)
  })

  it('takes a command that cannot reach the engine as the engine gone', async () => {
    const h = harness({ failSend: true })
    const preparing = settled(h.bridge.engine.prepare(() => {}))
    h.open()
    expect(await preparing).toEqual({ error: 'The speech engine went away' })
  })
})

describe('podSpeechReply', () => {
  const isPcm = (audio: unknown, frames: number): audio is string =>
    typeof audio === 'string' && audio.length === podSpeechBase64Length(frames)

  it('keeps the replies the engine sends, field by field', () => {
    expect(podSpeechReply({ type: 'progress', fraction: null, generation: 3 }, isPcm)).toEqual({
      type: 'progress',
      fraction: null
    })
    expect(
      podSpeechReply(
        { type: 'audio', id: 4, epoch: 2, sampleRate: 24000, frames: 4, audio: FOUR },
        isPcm
      )
    ).toEqual({ type: 'audio', id: 4, epoch: 2, sampleRate: 24000, frames: 4, audio: FOUR })
    expect(podSpeechReply({ type: 'dropped', id: 1, epoch: 0 }, isPcm)).toEqual({
      type: 'dropped',
      id: 1,
      epoch: 0
    })
  })

  it('refuses anything else a page could post', () => {
    const audio = { type: 'audio', id: 1, epoch: 1, sampleRate: 24000, frames: 4, audio: FOUR }
    for (const value of [
      null,
      'ready',
      { type: 'ready', cached: 'yes', bytes: 1 },
      { type: 'ready', cached: true, bytes: -1 },
      { ...audio, audio: [1, 2] },
      { ...audio, id: '1' },
      { ...audio, sampleRate: 0 },
      { ...audio, sampleRate: 48000 },
      { ...audio, frames: -1 },
      { ...audio, frames: 0 },
      { ...audio, frames: 2.5 },
      { ...audio, frames: 5 },
      { ...audio, audio: 'A' },
      { ...audio, epoch: 1.5 },
      {
        ...audio,
        frames: POD_SPEECH_MAX_FRAMES + 1,
        audio: 'A'.repeat(podSpeechBase64Length(POD_SPEECH_MAX_FRAMES + 1))
      },
      { type: 'error', id: 1, epoch: Number.NaN, message: 'x' },
      { type: 'speak', id: 1, epoch: 1, text: 'x' }
    ]) {
      expect(podSpeechReply(value, isPcm)).toBeNull()
    }
  })
})

describe('createPodSpeechDownload', () => {
  const files = {
    'chibi-tts': { size: 3_100_096, file: 'chibi-runtime/chibi-tts-int4.gguf' },
    'chibi-yomi': { size: 6_764_960, file: 'chibi-runtime/chibi-yomi-int4.gguf' },
    'chibi-yomi:words': { size: 193_974, file: 'words.tsv' }
  }

  it('weighs progress by size and counts every fetched file, with or without a length', () => {
    const reports: (number | null)[] = []
    const download = createPodSpeechDownload(files, (fraction) => reports.push(fraction))
    download.fetched(
      'https://huggingface.co/simulacra-inc/chibi-tts/resolve/f1d9/chibi-runtime/chibi-tts-int4.gguf'
    )
    download.fetched(
      'https://huggingface.co/simulacra-inc/chibi-yomi/resolve/d76d/words.tsv?download=1'
    )
    download.progress('chibi-tts')(1)
    expect(reports.at(-1)).toBeCloseTo(3_100_096 / 10_059_030, 6)
    expect(download.summary()).toEqual({ cached: false, bytes: 3_294_070 })
  })

  it('reports a load from Cache Storage as cached, with nothing downloaded', () => {
    const download = createPodSpeechDownload(files, () => {})
    expect(download.summary()).toEqual({ cached: true, bytes: 0 })
  })
})
