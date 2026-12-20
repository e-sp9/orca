import { afterEach, describe, expect, it, vi } from 'vitest'
import { podSpeechBarContent } from './pod-speech-bar'
import type { PodSpeechState } from './pod-speech-session'
import { podSpeechWebPlayer } from './pod-speech-web'

/** A Web Audio context whose sources end only when the test says so, as a suspended one does. */
function fakeAudio() {
  const sources: {
    onended: (() => void) | null
    stops: number
    disconnects: number
    started: boolean
  }[] = []
  class FakeContext {
    destination = {}
    resume() {
      return Promise.resolve()
    }
    createBuffer(_channels: number, frames: number, rate: number) {
      return { duration: frames / rate, getChannelData: () => new Float32Array(frames) }
    }
    createBufferSource() {
      const source = {
        buffer: null,
        onended: null,
        stops: 0,
        disconnects: 0,
        started: false,
        connect() {},
        disconnect() {
          source.disconnects += 1
        },
        start() {
          source.started = true
        },
        stop() {
          source.stops += 1
        }
      }
      sources.push(source)
      return source
    }
  }
  vi.stubGlobal('AudioContext', FakeContext)
  return sources
}

const clip = { sampleRate: 24_000, frames: 2_400, audio: new Float32Array(2_400) }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('podSpeechWebPlayer', () => {
  it('stops and cuts off a sentence a suspended context never ends, and fails the reading', async () => {
    vi.useFakeTimers()
    const sources = fakeAudio()
    const player = podSpeechWebPlayer()
    const playing = player.play(clip, 1).then(
      (result) => ({ result }),
      (error: Error) => ({ error: error.message })
    )
    vi.advanceTimersByTime(100 + 1500)
    expect(await playing).toEqual({ error: 'The audio output did not play the sentence' })
    expect(sources[0]).toMatchObject({ stops: 1, disconnects: 1 })
    // A later stop finds nothing left playing.
    player.stop()
    expect(sources[0]).toMatchObject({ stops: 1, disconnects: 1 })
  })

  it('ends a sentence the context played, and stops one cut short', async () => {
    const sources = fakeAudio()
    const player = podSpeechWebPlayer()
    const ended = player.play(clip, 1)
    sources[0]?.onended?.()
    expect(await ended).toBe('ended')
    expect(sources[0]).toMatchObject({ stops: 0, disconnects: 1 })
    const stopped = player.play(clip, 1)
    player.stop()
    expect(await stopped).toBe('stopped')
    expect(sources[1]).toMatchObject({ stops: 1, disconnects: 1 })
  })
})

describe('podSpeechBarContent', () => {
  const idle: PodSpeechState = {
    handsfree: true,
    model: 'ready',
    progress: null,
    current: null,
    failure: null
  }

  it('puts a reading under way, and its stop, before an earlier failure', () => {
    expect(
      podSpeechBarContent({
        ...idle,
        current: { key: 'm2', source: 'manual', playing: true },
        failure: '読み上げに失敗しました。'
      })
    ).toEqual({ text: '読み上げ中', action: 'stop', failed: false })
    expect(podSpeechBarContent({ ...idle, failure: '読み上げに失敗しました。' })).toEqual({
      text: '読み上げに失敗しました。',
      action: 'retry',
      failed: true
    })
    expect(podSpeechBarContent(idle)).toBeNull()
  })
})
