import { expect, it } from 'vitest'
import { needsJa } from './pod-needs-ja'

it.each(['', ' ', '\u3000', ' \u3000\t'])('omits a blank preview %j', (preview) => {
  expect(needsJa.announce('Needs you', 1, preview, '開く')).toBe('Needs you 1 件。開く')
})

it.each([
  ['確認しますか？ ', '確認しますか？'],
  ['確認します。\u3000', '確認します。'],
  ['\u3000確認します! ', '確認します!'],
  ['\u3000確認してください \u3000', '確認してください。']
])('announces %j without surrounding whitespace or duplicate punctuation', (preview, sentence) => {
  expect(needsJa.announce('タブにない Needs you', 2, preview, '確認')).toBe(
    `タブにない Needs you 2 件。${sentence}確認`
  )
})
