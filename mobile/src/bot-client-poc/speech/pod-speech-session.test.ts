import { describe, expect, it } from 'vitest'
import type { PodSpeechClip, PodSpeechEngine, PodSpeechPlayer } from './pod-speech-platform'
import { createPodSpeechSession } from './pod-speech-session'

type Clip = PodSpeechClip & { sentence: string; epoch: number }
type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: Error) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** An engine whose model and sentences finish only when the test says so, and a player that plays
 *  until told to end; together they record what actually reached the speaker. */
function harness(options: { prepare?: 'later' | 'fail' } = {}) {
  const preparing = deferred<{ cached: boolean; bytes: number }>()
  const requests: { sentence: string; epoch: number; done: Deferred<Clip | null> }[] = []
  const cancels: number[] = []
  const played: Clip[] = []
  const epochs: number[] = []
  let playing: Deferred<'ended' | 'stopped'> | null = null
  let interrupted: ((epoch: number) => void) | null = null
  let prepares = 0
  let lost: (() => void) | null = null
  const engine: PodSpeechEngine<Clip> = {
    onLost(listener) {
      lost = listener
      return () => {
        lost = null
      }
    },
    prepare() {
      prepares += 1
      if (options.prepare === 'fail' && prepares === 1) {
        return Promise.reject(new Error('offline'))
      }
      return options.prepare === 'later' && prepares === 1
        ? preparing.promise
        : Promise.resolve({ cached: true, bytes: 0 })
    },
    synthesize(sentence, epoch) {
      const done = deferred<Clip | null>()
      requests.push({ sentence, epoch, done })
      return done.promise
    },
    cancel(epoch) {
      cancels.push(epoch)
    }
  }
  const player: PodSpeechPlayer<Clip> = {
    play(clip, epoch) {
      played.push(clip)
      epochs.push(epoch)
      playing = deferred()
      return playing.promise
    },
    stop() {
      playing?.resolve('stopped')
      playing = null
    },
    onInterrupted(listener) {
      interrupted = listener
      return () => {
        interrupted = null
      }
    }
  }
  const metrics: string[] = []
  const session = createPodSpeechSession({
    engine,
    player,
    lookahead: 2,
    onMetric: (metric) => metrics.push(metric.kind)
  })
  const synthesize = async (index: number) => {
    const request = requests[index]
    if (!request) {
      throw new Error(`no request ${index}`)
    }
    request.done.resolve({
      sampleRate: 24000,
      frames: 100,
      sentence: request.sentence,
      epoch: request.epoch
    })
    await settle()
  }
  const end = async (result: 'ended' | 'stopped' = 'ended') => {
    playing?.resolve(result)
    playing = null
    await settle()
  }
  return {
    session,
    player,
    loseEngine: () => lost?.(),
    /** The platform took the audio away from reading `epoch` (a call, voice input). */
    interrupt: (epoch: number) => interrupted?.(epoch),
    epochs,
    requests,
    cancels,
    played,
    metrics,
    preparing,
    synthesize,
    end,
    prepares: () => prepares
  }
}

describe('createPodSpeechSession', () => {
  it('plays sentences in order with a bounded lookahead', async () => {
    const h = harness()
    h.session.speak('m1', '一つ目です。二つ目です。三つ目です。四つ目です。', 'manual')
    await settle()
    expect(h.requests.map((each) => each.sentence)).toEqual(['一つ目です。', '二つ目です。'])
    await h.synthesize(0)
    expect(h.played.map((clip) => clip.sentence)).toEqual(['一つ目です。'])
    expect(h.session.getState().current).toEqual({ key: 'm1', source: 'manual', playing: true })
    expect(h.requests).toHaveLength(3)
    await h.synthesize(1)
    await h.synthesize(2)
    expect(h.requests).toHaveLength(3)
    await h.end()
    expect(h.requests).toHaveLength(4)
    await h.end()
    await h.synthesize(3)
    expect(h.played.map((clip) => clip.sentence)).toEqual([
      '一つ目です。',
      '二つ目です。',
      '三つ目です。'
    ])
    await h.end()
    expect(h.played).toHaveLength(4)
    await h.end()
    expect(h.session.getState().current).toBeNull()
    expect(h.metrics).toEqual(['prepared', 'first-play'])
  })

  it('never plays a sentence that finishes after a stop', async () => {
    const h = harness()
    h.session.speak('m1', '一つ目です。二つ目です。', 'manual')
    await settle()
    h.session.stop()
    await h.synthesize(0)
    await h.synthesize(1)
    expect(h.played).toEqual([])
    expect(h.cancels).toEqual([1, 2])
    expect(h.session.getState().current).toBeNull()
  })

  it('stops the sentence playing and drops the ones synthesized ahead', async () => {
    const h = harness()
    h.session.speak('m1', '一つ目です。二つ目です。三つ目です。', 'manual')
    await settle()
    await h.synthesize(0)
    await h.synthesize(1)
    h.session.stop()
    await settle()
    await h.synthesize(2)
    await h.end()
    expect(h.played.map((clip) => clip.sentence)).toEqual(['一つ目です。'])
    expect(h.requests).toHaveLength(3)
    expect(h.cancels).toEqual([1, 2])
  })

  it('switches to another reply at once, and the first reply never comes back', async () => {
    const h = harness()
    h.session.speak('m1', '古い返信です。まだ続きます。', 'manual')
    await settle()
    h.session.speak('m2', '新しい返信です。', 'manual')
    await settle()
    await h.synthesize(0)
    await h.synthesize(1)
    expect(h.played).toEqual([])
    await h.synthesize(2)
    expect(h.played.map((clip) => clip.sentence)).toEqual(['新しい返信です。'])
    expect(h.played.every((clip) => clip.epoch === 2)).toBe(true)
  })

  it('reads hands-free replies one after another, and none while hands-free is off', async () => {
    const h = harness()
    h.session.speak('m0', '読まれない返信です。', 'auto')
    await settle()
    expect(h.prepares()).toBe(0)
    h.session.setHandsfree(true)
    await settle()
    expect(h.session.getState().model).toBe('ready')
    h.session.speak('m1', '一つ目の返信です。', 'auto')
    h.session.speak('m2', '二つ目の返信です。', 'auto')
    h.session.speak('m2', '二つ目の返信です。', 'auto')
    await settle()
    await h.synthesize(0)
    await h.end()
    await h.synthesize(1)
    await h.end()
    expect(h.played.map((clip) => clip.sentence)).toEqual([
      '一つ目の返信です。',
      '二つ目の返信です。'
    ])
    h.session.speak('m3', '三つ目の返信です。', 'auto')
    await settle()
    h.session.setHandsfree(false)
    await h.synthesize(2)
    expect(h.played).toHaveLength(2)
    expect(h.session.getState()).toMatchObject({ handsfree: false, current: null })
  })

  it('waits for the model, and a stop while it prepares keeps the reply silent', async () => {
    const h = harness({ prepare: 'later' })
    h.session.speak('m1', '準備のあとに読む返信です。', 'manual')
    await settle()
    expect(h.session.getState()).toMatchObject({
      model: 'preparing',
      current: { key: 'm1', playing: false }
    })
    h.session.stop()
    h.preparing.resolve({ cached: false, bytes: 10 })
    await settle()
    expect(h.session.getState().model).toBe('ready')
    expect(h.requests).toEqual([])
  })

  it('recovers from a failed download: retry reads the tapped reply, dismiss turns hands-free off', async () => {
    const h = harness({ prepare: 'fail' })
    h.session.setHandsfree(true)
    h.session.speak('m1', '取得に失敗した返信です。', 'manual')
    await settle()
    expect(h.session.getState()).toMatchObject({ model: 'failed', current: null })
    expect(h.session.getState().failure).toContain('取得できませんでした')
    h.session.speak('m2', '失敗中は読まない返信です。', 'auto')
    h.session.retry()
    await settle()
    await h.synthesize(0)
    expect(h.played.map((clip) => clip.sentence)).toEqual(['取得に失敗した返信です。'])
    h.session.dismissFailure()
    expect(h.session.getState()).toMatchObject({ handsfree: false, failure: null, current: null })
  })

  it('turns a synthesis failure into a failure to retry, not a crash', async () => {
    const h = harness()
    h.session.speak('m1', '一つ目です。二つ目です。', 'manual')
    await settle()
    h.requests[0]?.done.reject(new Error('engine lost'))
    await settle()
    expect(h.session.getState()).toMatchObject({ model: 'cold', current: null })
    expect(h.session.getState().failure).toContain('失敗しました')
    h.requests[1]?.done.reject(new Error('engine lost'))
    await settle()
    h.session.retry()
    await settle()
    expect(h.requests.slice(2).map((each) => each.sentence)).toEqual([
      '一つ目です。',
      '二つ目です。'
    ])
  })

  it('shows a failure when the platform cannot play, and plays again on retry', async () => {
    const h = harness()
    const play = h.player.play
    h.player.play = () => Promise.reject(new Error('no audio track'))
    h.session.speak('m1', '再生できない返信です。', 'manual')
    await settle()
    await h.synthesize(0)
    expect(h.session.getState()).toMatchObject({ model: 'ready', current: null })
    expect(h.session.getState().failure).toContain('失敗しました')
    h.player.play = play
    h.session.retry()
    await settle()
    await h.synthesize(1)
    expect(h.played.map((clip) => clip.sentence)).toEqual(['再生できない返信です。'])
  })

  it('starts a lost engine again on the next reading, without a failure', async () => {
    const h = harness()
    h.session.setHandsfree(true)
    await settle()
    h.loseEngine()
    expect(h.session.getState()).toMatchObject({ model: 'cold', failure: null })
    h.session.speak('m1', '再起動後の返信です。', 'auto')
    await settle()
    expect(h.prepares()).toBe(2)
    expect(h.requests.map((each) => each.sentence)).toEqual(['再起動後の返信です。'])
  })

  it('turning hands-free off clears a failed download', async () => {
    const h = harness({ prepare: 'fail' })
    h.session.setHandsfree(true)
    await settle()
    expect(h.session.getState().model).toBe('failed')
    h.session.setHandsfree(false)
    expect(h.session.getState()).toMatchObject({ handsfree: false, model: 'cold', failure: null })
  })

  it('ignores replies with nothing to say', async () => {
    const h = harness()
    h.session.speak('m1', 'NO_REPLY', 'manual')
    h.session.speak('m2', '```\ncode\n```', 'manual')
    await settle()
    expect(h.requests.map((each) => each.sentence)).toEqual(['コードは画面で確認してください。'])
  })

  it("forgets a failure when the chat changes, so a retry never reads another chat's reply", async () => {
    const h = harness({ prepare: 'fail' })
    h.session.setChat('a')
    h.session.speak('a1', 'A の返信です。', 'manual')
    await settle()
    expect(h.session.getState().failure).toContain('取得できませんでした')
    h.session.setChat('b')
    expect(h.session.getState()).toMatchObject({ failure: null, model: 'cold', current: null })
    h.session.retry()
    await settle()
    expect(h.requests).toEqual([])
    h.session.speak('b1', 'B の返信です。', 'manual')
    await settle()
    expect(h.requests.map((each) => each.sentence)).toEqual(['B の返信です。'])
  })

  it('shows nothing in the chat moved to when a download asked for in another fails', async () => {
    const h = harness({ prepare: 'later' })
    h.session.setChat('a')
    h.session.setHandsfree(true)
    h.session.speak('a1', 'A の返信です。', 'manual')
    await settle()
    expect(h.session.getState()).toMatchObject({ model: 'preparing', current: { key: 'a1' } })
    h.session.setChat('b')
    h.preparing.reject(new Error('offline'))
    await settle()
    expect(h.session.getState()).toMatchObject({ model: 'cold', failure: null, current: null })
    // Hands-free still reads here: the next reply prepares the model again.
    h.session.speak('b1', 'B の返信です。', 'auto')
    await settle()
    expect(h.prepares()).toBe(2)
    expect(h.requests.map((each) => each.sentence)).toEqual(['B の返信です。'])
  })

  it('shows a failed download in the chat that asked for it, even after a visit elsewhere', async () => {
    const h = harness({ prepare: 'later' })
    h.session.setChat('a')
    h.session.speak('a1', 'A の返信です。', 'manual')
    await settle()
    h.session.setChat('b')
    h.session.setChat('a')
    h.preparing.reject(new Error('offline'))
    await settle()
    expect(h.session.getState().model).toBe('failed')
    expect(h.session.getState().failure).toContain('取得できませんでした')
  })

  it('clears an earlier failure when a new reading starts, so its stop shows', async () => {
    const h = harness()
    const play = h.player.play
    h.player.play = () => Promise.reject(new Error('no audio track'))
    h.session.speak('m1', '再生できない返信です。', 'manual')
    await settle()
    await h.synthesize(0)
    expect(h.session.getState()).toMatchObject({ model: 'ready', current: null })
    expect(h.session.getState().failure).toContain('失敗しました')
    h.player.play = play
    h.session.speak('m2', '別の返信です。', 'manual')
    expect(h.session.getState()).toMatchObject({
      failure: null,
      current: { key: 'm2', playing: false }
    })
    h.session.retry()
    await settle()
    expect(h.requests.map((each) => each.sentence)).toEqual([
      '再生できない返信です。',
      '別の返信です。'
    ])
  })

  it('stops the whole reading when the platform takes the audio between two sentences', async () => {
    const h = harness()
    h.session.setHandsfree(true)
    await settle()
    h.session.speak('m1', '一つ目です。二つ目です。三つ目です。', 'auto')
    h.session.speak('m2', '待っている返信です。', 'auto')
    await settle()
    await h.synthesize(0)
    const reading = h.epochs[0] ?? -1
    await h.end()
    // The next sentence is still being synthesized when a call takes the focus.
    h.interrupt(reading - 1)
    expect(h.session.getState().current).not.toBeNull()
    h.interrupt(reading)
    expect(h.session.getState().current).toBeNull()
    await h.synthesize(1)
    await h.synthesize(2)
    await settle()
    expect(h.played.map((clip) => clip.sentence)).toEqual(['一つ目です。'])
    expect(h.requests.map((each) => each.sentence)).not.toContain('待っている返信です。')
    expect(h.cancels.at(-1)).toBeGreaterThan(reading)
  })

  it('counts the time to the first sentence only once that sentence really played', async () => {
    const h = harness()
    h.session.speak('m1', '黙って終わる返信です。', 'manual')
    await settle()
    await h.synthesize(0)
    await h.end('stopped')
    expect(h.metrics).toEqual(['prepared'])
    h.session.speak('m2', '聞こえる返信です。', 'manual')
    await settle()
    await h.synthesize(1)
    expect(h.metrics).toEqual(['prepared'])
    await h.end()
    expect(h.metrics).toEqual(['prepared', 'first-play'])
  })
})
