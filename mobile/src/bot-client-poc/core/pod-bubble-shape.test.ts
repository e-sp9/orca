import { describe, expect, it } from 'vitest'
import { POD_PILL_MAX_UNITS, podIsPillReply, podIsPillText, podTextUnits } from './pod-bubble-shape'
import { podParseMarkdown } from './pod-markdown'

describe('podTextUnits', () => {
  it('counts a full-width glyph as two half-width ones', () => {
    expect(podTextUnits('Done')).toBe(4)
    expect(podTextUnits('やあ')).toBe(4)
    expect(podTextUnits('OK です')).toBe(7)
    expect(podTextUnits('')).toBe(0)
    expect(podTextUnits('ｶﾅ')).toBe(2)
    expect(podTextUnits('👩🏽‍💻👨‍👩‍👧‍👦🏳️‍🌈')).toBe(6)
    expect(podTextUnits('葛󠄀')).toBe(2)
  })
})

describe('podIsPillText', () => {
  it('takes one short line as a pill', () => {
    expect(podIsPillText('やあ')).toBe(true)
    expect(podIsPillText('了解')).toBe(true)
    expect(podIsPillText('  Looks good, send it.  ')).toBe(true)
    expect(podIsPillText('あ'.repeat(POD_PILL_MAX_UNITS / 2))).toBe(true)
  })

  it('keeps the roomier bubble for a longer line, several lines and no words at all', () => {
    expect(podIsPillText('あ'.repeat(POD_PILL_MAX_UNITS / 2 + 1))).toBe(false)
    expect(podIsPillText('a'.repeat(POD_PILL_MAX_UNITS + 1))).toBe(false)
    expect(podIsPillText('了解\nです')).toBe(false)
    expect(podIsPillText('了解\u2028です')).toBe(false)
    expect(podIsPillText('了解\u2029')).toBe(false)
    expect(podIsPillText('   ')).toBe(false)
  })
})

describe('podIsPillReply', () => {
  it('takes a reply that is one short paragraph, marks and all', () => {
    expect(podIsPillReply(podParseMarkdown('こんにちは。'))).toBe(true)
    expect(podIsPillReply(podParseMarkdown('**了解**しました'))).toBe(true)
  })

  it('keeps the bubble for structure, however short: a list, a heading, code, two paragraphs', () => {
    expect(podIsPillReply(podParseMarkdown('- 了解'))).toBe(false)
    expect(podIsPillReply(podParseMarkdown('## 了解'))).toBe(false)
    expect(podIsPillReply(podParseMarkdown('```\nok\n```'))).toBe(false)
    expect(podIsPillReply(podParseMarkdown('了解\n\nです'))).toBe(false)
    expect(podIsPillReply(podParseMarkdown('了解\nです'))).toBe(false)
    expect(podIsPillReply([])).toBe(false)
  })
})
