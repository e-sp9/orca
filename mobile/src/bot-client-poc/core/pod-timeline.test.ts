import { describe, expect, it } from 'vitest'
import { POD_GLYPH_PALETTE } from './pod-shapes'
import type { PodMessage } from './pod-chat-model'
import {
  podContrastRatio,
  podGlyphColors,
  podGlyphMarkOn,
  podLuminance,
  POD_GLYPH_MARK_DARK,
  POD_GLYPH_MARK_LIGHT
} from './pod-glyph-contrast'
import { POD_MAX_TIME_MS, podValidTime } from './pod-time'
import { podChatRows, POD_TIMELINE_PAUSE_MS, podTimeLabel, podTimeline } from './pod-timeline'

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
    expect(podGlyphColors('#141414', '#0B0B0C')).toEqual({ fill: '#EDEDEA', mark: '#141414' })
    // The Dark canvas is the glyph's own black: it flips there too.
    expect(podGlyphColors('#141414', '#141414')).toEqual({ fill: '#EDEDEA', mark: '#141414' })
    expect(podGlyphColors('#141414', '#FFFFFF')).toEqual({ fill: '#141414', mark: '#FFFFFF' })
    for (const color of ['#c97a2b', '#1f7aec', '#16a34a', '#7c3aed', '#52525b', '#4f46e5']) {
      expect(podGlyphColors(color, '#0B0B0C').fill).toBe(color)
      expect(podGlyphColors(color, '#141414').fill).toBe(color)
      expect(podGlyphColors(color, '#FFFFFF').fill).toBe(color)
    }
  })

  it('flips a near-white host colour on the light canvas', () => {
    expect(podGlyphColors('#FAFAFA', '#FFFFFF')).toEqual({ fill: '#161616', mark: '#FFFFFF' })
  })

  it('gives a light fill (amber) a dark mark, and a deep fill a white one', () => {
    // White on #F59E0B is about 2.2:1; near-black is about 8.6:1.
    expect(podContrastRatio(POD_GLYPH_MARK_LIGHT, '#F59E0B')).toBeLessThan(2.5)
    expect(podGlyphColors('#F59E0B', '#FFFFFF')).toEqual({
      fill: '#F59E0B',
      mark: POD_GLYPH_MARK_DARK
    })
    expect(podGlyphColors('#F59E0B', '#0B0B0C').mark).toBe(POD_GLYPH_MARK_DARK)
    for (const fill of ['#7c3aed', '#e11d48', '#4f46e5', '#141414', '#52525b']) {
      expect(podGlyphMarkOn(fill)).toBe(POD_GLYPH_MARK_LIGHT)
    }
    for (const fill of ['#F59E0B', '#FACC15', '#A3E635', '#EDEDEA']) {
      expect(podGlyphMarkOn(fill)).toBe(POD_GLYPH_MARK_DARK)
    }
  })

  it('always picks the mark with the higher contrast on its fill (never under 4.2:1)', () => {
    const hostColors = ['#141414', '#c97a2b', '#1f7aec', '#16a34a', '#7c3aed', '#0d9488']
    for (const color of [...POD_GLYPH_PALETTE, ...hostColors, '#e11d48', '#4f46e5', '#52525b']) {
      for (const canvas of ['#FFFFFF', '#141414']) {
        const { fill, mark } = podGlyphColors(color, canvas)
        const other = mark === POD_GLYPH_MARK_LIGHT ? POD_GLYPH_MARK_DARK : POD_GLYPH_MARK_LIGHT
        expect(podContrastRatio(mark, fill)!).toBeGreaterThanOrEqual(podContrastRatio(other, fill)!)
        expect(podContrastRatio(mark, fill)!).toBeGreaterThanOrEqual(4.2)
      }
    }
  })
})

describe('time values', () => {
  it('takes only finite times a Date can hold', () => {
    expect(podValidTime(0)).toBe(0)
    expect(podValidTime(POD_MAX_TIME_MS)).toBe(POD_MAX_TIME_MS)
    expect(podValidTime(-POD_MAX_TIME_MS)).toBe(-POD_MAX_TIME_MS)
    for (const bad of [
      null,
      undefined,
      Number.NaN,
      Infinity,
      -Infinity,
      POD_MAX_TIME_MS + 1,
      1e300
    ]) {
      expect(podValidTime(bad)).toBeNull()
    }
  })

  it('never labels with NaN, whatever the host sends', () => {
    for (const bad of [Number.NaN, Infinity, 9e15, -9e15]) {
      expect(podTimeLabel(bad, NOW)).toBe('')
      const labels = podTimeline([say('a', bad), say('b', NOW)], NOW)
        .filter((entry) => entry.kind === 'time')
        .map((entry) => (entry.kind === 'time' ? entry.label : ''))
      expect(labels).toEqual(['今日 9:30'])
      expect(labels.join('')).not.toContain('NaN')
    }
    // A `now` out of range still gives a full, readable date.
    expect(podTimeLabel(new Date(2026, 11, 6, 8, 5).getTime(), 9e15)).toBe('2026/12/6 8:05')
  })

  it('puts a line at a pause of exactly 30 minutes, not at 29:59', () => {
    const start = NOW - 60 * MINUTE
    expect(
      shape([
        say('a', start),
        say('b', start + POD_TIMELINE_PAUSE_MS - 1000),
        say('c', start + POD_TIMELINE_PAUSE_MS - 1000 + POD_TIMELINE_PAUSE_MS)
      ])
    ).toEqual(['time:今日 8:30', 'a:none', 'b:group', 'time:今日 9:29', 'c:none'])
  })

  it('starts a new day across the year end', () => {
    const eve = new Date(2026, 11, 31, 23, 50).getTime()
    const newYear = new Date(2027, 0, 1, 0, 5).getTime()
    const lines = (now: number) =>
      podTimeline([say('a', eve), say('b', newYear)], now).flatMap((entry) =>
        entry.kind === 'time' ? [entry.label] : []
      )
    expect(lines(new Date(2027, 0, 1, 0, 10).getTime())).toEqual(['昨日 23:50', '今日 0:05'])
    expect(lines(new Date(2027, 0, 3, 12, 0).getTime())).toEqual(['2026/12/31 23:50', '1/1 0:05'])
  })

  it('never runs the clock backwards when the host timed rows out of order', () => {
    const ten = new Date(2026, 11, 6, 10, 0).getTime()
    // 10:00, then a row timed 9:00 (observed late), then 9:45: no line for either, labels stay in order.
    expect(
      shape([say('a', ten), say('b', ten - 60 * MINUTE), say('c', ten - 15 * MINUTE)])
    ).toEqual(['time:今日 10:00', 'a:none', 'b:group', 'c:group'])
    // A row timed the day before, after one timed today, starts no "yesterday" line.
    const justAfterMidnight = new Date(2026, 11, 6, 0, 10).getTime()
    expect(
      shape([say('a', justAfterMidnight), say('b', justAfterMidnight - 20 * MINUTE, 'user')])
    ).toEqual(['time:今日 0:10', 'a:none', 'b:turn'])
    // The next row after the pause is measured from the latest time so far.
    expect(
      shape([say('a', ten), say('b', ten - 60 * MINUTE), say('c', ten + 20 * MINUTE)])
    ).toEqual(['time:今日 10:00', 'a:none', 'b:group', 'c:group'])
  })
})

it('moves only outstanding questions to the dock and returns an answer to its journal position', () => {
  const ask = {
    kind: 'ask',
    id: 'one',
    itemId: 'ask',
    revision: 1,
    questions: [],
    state: 'pending',
    answered: {},
    at: NOW
  } as const
  const first: PodMessage = { ...ask, questions: [] }
  const other: PodMessage = { ...first, id: 'two' }
  const settled: PodMessage = { ...first, state: 'answered' }
  const later = say('reply', NOW + MINUTE)
  const before = podChatRows([first, later, other], NOW)
  expect(before.waiting).toEqual([first, other])
  expect(before.entries.flatMap((row) => (row.kind === 'message' ? [row.message.id] : []))).toEqual(
    ['reply']
  )
  const after = podChatRows([settled, later, other], NOW)
  expect(after.waiting).toEqual([other])
  expect(after.entries.flatMap((row) => (row.kind === 'message' ? [row.message.id] : []))).toEqual([
    'one',
    'reply'
  ])
})
