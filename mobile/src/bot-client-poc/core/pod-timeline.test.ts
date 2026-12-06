import { describe, expect, it } from 'vitest'
import type { PodMessage } from './pod-chat-model'
import { podContrastRatio, podGlyphColors, podLuminance } from './pod-glyph-contrast'
import { POD_TIMELINE_PAUSE_MS, podTimeLabel, podTimeline } from './pod-timeline'

const MINUTE = 60_000
// 2026-12-06 09:30 local time.
const NOW = new Date(2026, 11, 6, 9, 30).getTime()

const say = (
  id: string,
  at: number | null,
  role: 'user' | 'assistant' = 'assistant'
): PodMessage => ({
  kind: 'text',
  id,
  role,
  text: id,
  at,
  streaming: false
})

const shape = (messages: PodMessage[]) =>
  podTimeline(messages, NOW).map((entry) =>
    entry.kind === 'time' ? `time:${entry.label}` : `${entry.message.id}:${entry.gap}`
  )

describe('podTimeLabel', () => {
  it('says today, yesterday, a date this year, and a full date before that', () => {
    expect(podTimeLabel(new Date(2026, 11, 6, 8, 5).getTime(), NOW)).toBe('今日 8:05')
    expect(podTimeLabel(new Date(2026, 11, 5, 21, 10).getTime(), NOW)).toBe('昨日 21:10')
    expect(podTimeLabel(new Date(2026, 11, 4, 9, 0).getTime(), NOW)).toBe('12/4 9:00')
    expect(podTimeLabel(new Date(2025, 11, 31, 23, 59).getTime(), NOW)).toBe('2025/12/31 23:59')
  })

  it('takes yesterday across a month start', () => {
    const firstOfMonth = new Date(2026, 11, 1, 7, 0).getTime()
    expect(podTimeLabel(new Date(2026, 10, 30, 22, 0).getTime(), firstOfMonth)).toBe('昨日 22:00')
  })
})

describe('podTimeline', () => {
  it('opens with a time line, keeps one side close and widens at a turn', () => {
    const start = NOW - 10 * MINUTE
    expect(
      shape([
        say('a', start),
        say('b', start + MINUTE),
        say('c', start + 2 * MINUTE, 'user'),
        say('d', start + 3 * MINUTE)
      ])
    ).toEqual(['time:今日 9:20', 'a:none', 'b:group', 'c:turn', 'd:turn'])
  })

  it('adds a time line after a long pause and when the day changes', () => {
    const late = new Date(2026, 11, 5, 23, 50).getTime()
    expect(
      shape([
        say('a', late),
        say('b', late + 20 * MINUTE),
        say('c', late + 20 * MINUTE + POD_TIMELINE_PAUSE_MS)
      ])
    ).toEqual(['time:昨日 23:50', 'a:none', 'time:今日 0:10', 'b:none', 'time:今日 0:40', 'c:none'])
  })

  it('never puts a time line on an untimed row, and starts one at the first timed row', () => {
    expect(shape([say('a', null), say('b', null, 'user'), say('c', NOW)])).toEqual([
      'a:none',
      'b:turn',
      'time:今日 9:30',
      'c:none'
    ])
  })

  it('counts cards, documents and the bot side as one speaker', () => {
    const visual: PodMessage = { kind: 'visual', id: 'v', file: 'x.html', title: null, at: NOW }
    const image: PodMessage = {
      kind: 'image',
      id: 'i',
      role: 'user',
      path: null,
      previewUri: null,
      at: NOW
    }
    expect(shape([say('a', NOW), visual, image])).toEqual([
      'time:今日 9:30',
      'a:none',
      'v:group',
      'i:turn'
    ])
  })
})

describe('podGlyphColors', () => {
  it('measures luminance and contrast, and ignores colours it cannot read', () => {
    expect(podLuminance('#FFFFFF')).toBeCloseTo(1)
    expect(podLuminance('#000000')).toBeCloseTo(0)
    expect(podLuminance('red')).toBeNull()
    expect(podContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21)
    expect(podGlyphColors('tomato', '#0B0B0C')).toEqual({ fill: 'tomato', mark: '#FFFFFF' })
  })

  it('flips a black glyph on the dark canvas and keeps coloured ones as they are', () => {
    expect(podGlyphColors('#141414', '#0B0B0C')).toEqual({ fill: '#EDEDEA', mark: '#161616' })
    expect(podGlyphColors('#141414', '#FFFFFF')).toEqual({ fill: '#141414', mark: '#FFFFFF' })
    for (const color of ['#c97a2b', '#1f7aec', '#16a34a', '#7c3aed', '#52525b', '#4f46e5']) {
      expect(podGlyphColors(color, '#0B0B0C').fill).toBe(color)
      expect(podGlyphColors(color, '#FFFFFF').fill).toBe(color)
    }
  })

  it('flips a near-white host colour on the light canvas', () => {
    expect(podGlyphColors('#FAFAFA', '#FFFFFF')).toEqual({ fill: '#161616', mark: '#FFFFFF' })
  })
})
