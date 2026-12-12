import { describe, expect, it } from 'vitest'
import { podUsageResetText, podUsageUpdatedText } from './pod-usage-time'

// Local times throughout, so the rules hold in whatever time zone the tests run. 2026-12-12 is a
// Saturday.
const at = (day: number, hour: number, minute: number) =>
  new Date(2026, 11, day, hour, minute).getTime()
const NOW = at(12, 12, 40)
const MINUTE = 60_000

describe('a window reset', () => {
  it('says an unused window starts counting once used, and an unknown reset as unknown', () => {
    expect(podUsageResetText(null, 0, NOW, false).text).toBe('未使用（開始後に計測）')
    expect(podUsageResetText(null, 12, NOW, false).text).toBe('リセット時刻未定')
    expect(podUsageResetText(Number.NaN, 12, NOW, false).text).toBe('リセット時刻未定')
  })

  it('marks a reset time that passed as waiting for the next reading', () => {
    const passed = podUsageResetText(NOW - MINUTE, 92, NOW, false)
    expect(passed).toMatchObject({ text: 'リセット時刻経過（更新待ち）', passed: true })
    expect(podUsageResetText(NOW, 92, NOW, false).passed).toBe(true)
  })

  it.each([
    [at(12, 13, 25), 'リセット', '13:25 リセット（あと 45分）'],
    [at(12, 15, 9), 'リセット', '15:09 リセット（あと 2時間29分）'],
    [at(12, 14, 40), 'リセット', '14:40 リセット（あと 2時間）'],
    [at(12, 12, 40) + 20_000, 'リセット', '12:40 リセット（あと 1分）'],
    [at(12, 23, 59), 'リセット', '23:59 リセット（あと 11時間19分）'],
    [at(13, 0, 1), 'リセット', '明日 00:01 リセット'],
    [at(13, 5, 59), 'リセット', '明日 05:59 リセット'],
    [at(14, 5, 59), 'リセット', '月曜 05:59 リセット'],
    [at(17, 18, 21), 'リセット', '木曜 18:21 リセット'],
    [at(18, 23, 59), 'リセット', '金曜 23:59 リセット'],
    [at(19, 3, 47), 'リセット', '12/19（土）03:47 リセット']
  ])('at %s it %s: %s', (resetsAt, _verb, text) => {
    expect(podUsageResetText(resetsAt, 40, NOW, false)).toMatchObject({ text, passed: false })
  })

  it('says 回復 for a window at its limit, and speaks hours and minutes', () => {
    expect(podUsageResetText(at(12, 15, 9), 100, NOW, true)).toEqual({
      text: '15:09 に回復（あと 2時間29分）',
      speech: '15時9分に回復、あと2時間29分',
      passed: false
    })
    expect(podUsageResetText(at(13, 5, 59), 100, NOW, true).text).toBe('明日 05:59 に回復')
    expect(podUsageResetText(at(14, 5, 59), 40, NOW, false).speech).toBe('月曜5時59分にリセット')
  })
})

describe('how old a reading is', () => {
  it.each([
    [NOW - 30_000, 'たった今更新', false],
    [NOW - 5 * MINUTE, '5分前に更新', false],
    [NOW - 31 * MINUTE, '31分前に更新', true],
    [NOW - 3 * 60 * MINUTE, '3時間前に更新', true],
    [at(10, 9, 5), '12/10 09:05 に更新', true],
    [NOW + 10 * MINUTE, '12:50 に更新', false],
    [NOW + 2 * MINUTE, 'たった今更新', false]
  ])('taken at %s reads %s', (updatedAt, text, stale) => {
    expect(podUsageUpdatedText(updatedAt, NOW)).toEqual({ text, stale })
  })

  it('has no history before any reading', () => {
    expect(podUsageUpdatedText(null, NOW)).toEqual({ text: '更新履歴なし', stale: false })
    expect(podUsageUpdatedText(0, NOW)).toEqual({ text: '更新履歴なし', stale: false })
  })
})
