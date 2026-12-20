import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPodSpeechBridge, podSpeechReply, type PodSpeechCommand } from './pod-speech-bridge'
import { createPodSpeechDownload } from './engine/pod-speech-download'

function harness(options: { failSend?: boolean } = {}) {
  const sent: PodSpeechCommand[] = []
  let wakes = 0
  const bridge = createPodSpeechBridge<string>({
    send(command) {
      if (options.failSend) {
        throw new Error('page gone')
      }
      sent.push(command)
    },
    wake() {
      wakes += 1
    },
    prepareTimeoutMs: 1000,
    speakTimeoutMs: 500
  })
  return { bridge, sent, wakes: () => wakes }
}

const settled = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ value }),
    (error: Error) => ({ error: error.message })
  )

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
    h.bridge.opened()
    expect(h.sent).toEqual([{ type: 'prepare' }])
    h.bridge.receive({ type: 'progress', fraction: 0.5 })
    h.bridge.receive({ type: 'ready', cached: false, bytes: 10_059_030 })
    expect(await first).toEqual({ cached: false, bytes: 10_059_030 })
    expect(await second).toEqual({ cached: false, bytes: 10_059_030 })
    expect(progress).toEqual([0.5])
    expect(await h.bridge.engine.prepare(() => {})).toEqual({ cached: true, bytes: 0 })
    expect(h.sent).toHaveLength(1)
  })

  it('prepares again after a failed download, on the engine already open', async () => {
    const h = harness()
    const failed = settled(h.bridge.engine.prepare(() => {}))
    h.bridge.opened()
    h.bridge.receive({ type: 'failed', message: 'Failed to fetch' })
    expect(await failed).toEqual({ error: 'Failed to fetch' })
    const again = h.bridge.engine.prepare(() => {})
    expect(h.sent).toEqual([{ type: 'prepare' }, { type: 'prepare' }])
    expect(h.wakes()).toBe(1)
    h.bridge.receive({ type: 'ready', cached: true, bytes: 0 })
    expect(await again).toEqual({ cached: true, bytes: 0 })
  })

  it('answers a cancelled sentence with nothing at once and ignores its late audio', async () => {
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.bridge.opened()
    h.bridge.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const old = h.bridge.engine.synthesize('古い文です。', 1)
    const current = h.bridge.engine.synthesize('新しい文です。', 2)
    h.bridge.engine.cancel(2)
    expect(await old).toBeNull()
    h.bridge.receive({
      type: 'audio',
      id: 1,
      epoch: 1,
      sampleRate: 24000,
      frames: 4,
      audio: 'b2xk'
    })
    h.bridge.receive({
      type: 'audio',
      id: 2,
      epoch: 2,
      sampleRate: 24000,
      frames: 4,
      audio: 'bmV3'
    })
    expect(await current).toEqual({ sampleRate: 24000, frames: 4, audio: 'bmV3' })
    expect(h.sent.at(-1)).toEqual({ type: 'cancel', epoch: 2 })
  })

  it('fails everything waiting when the engine goes away, and wakes it again', async () => {
    const h = harness()
    const ready = h.bridge.engine.prepare(() => {})
    h.bridge.opened()
    h.bridge.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const speaking = settled(h.bridge.engine.synthesize('一文です。', 1))
    const lost: string[] = []
    h.bridge.engine.onLost?.(() => lost.push('lost'))
    h.bridge.lost('render process gone')
    h.bridge.lost('render process gone')
    expect(lost).toEqual(['lost'])
    expect(await speaking).toEqual({ error: 'render process gone' })
    expect(await settled(h.bridge.engine.synthesize('一文です。', 1))).toEqual({
      error: 'The speech model is not ready'
    })
    void h.bridge.engine.prepare(() => {})
    expect(h.wakes()).toBe(2)
  })

  it('gives up on a model that never loads and a sentence that never comes back', async () => {
    vi.useFakeTimers()
    const h = harness()
    const preparing = settled(h.bridge.engine.prepare(() => {}))
    h.bridge.opened()
    vi.advanceTimersByTime(1000)
    expect(await preparing).toEqual({ error: 'The speech model took too long to load' })
    const ready = h.bridge.engine.prepare(() => {})
    h.bridge.receive({ type: 'ready', cached: true, bytes: 0 })
    await ready
    const speaking = settled(h.bridge.engine.synthesize('一文です。', 1))
    vi.advanceTimersByTime(500)
    expect(await speaking).toEqual({ error: 'The speech engine did not answer' })
  })

  it('takes a command that cannot reach the engine as the engine gone', async () => {
    const h = harness({ failSend: true })
    const preparing = settled(h.bridge.engine.prepare(() => {}))
    h.bridge.opened()
    expect(await preparing).toEqual({ error: 'The speech engine went away' })
  })
})

describe('podSpeechReply', () => {
  const isText = (audio: unknown): audio is string => typeof audio === 'string'

  it('keeps the replies the engine sends, field by field', () => {
    expect(podSpeechReply({ type: 'progress', fraction: null, generation: 3 }, isText)).toEqual({
      type: 'progress',
      fraction: null
    })
    expect(
      podSpeechReply(
        { type: 'audio', id: 4, epoch: 2, sampleRate: 24000, frames: 2, audio: 'AAA=' },
        isText
      )
    ).toEqual({ type: 'audio', id: 4, epoch: 2, sampleRate: 24000, frames: 2, audio: 'AAA=' })
    expect(podSpeechReply({ type: 'dropped', id: 1, epoch: 0 }, isText)).toEqual({
      type: 'dropped',
      id: 1,
      epoch: 0
    })
  })

  it('refuses anything else a page could post', () => {
    for (const value of [
      null,
      'ready',
      { type: 'ready', cached: 'yes', bytes: 1 },
      { type: 'audio', id: 1, epoch: 1, sampleRate: 24000, frames: 2, audio: [1, 2] },
      { type: 'audio', id: '1', epoch: 1, sampleRate: 24000, frames: 2, audio: 'AAA=' },
      { type: 'error', id: 1, epoch: Number.NaN, message: 'x' },
      { type: 'speak', id: 1, epoch: 1, text: 'x' }
    ]) {
      expect(podSpeechReply(value, isText)).toBeNull()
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
