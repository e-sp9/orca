import { describe, expect, it } from 'vitest'
import {
  podBotStatus,
  podBotStatusLabel,
  podHostPathLabel,
  podHostStateLabel,
  podPreviewLine,
  podThemeChoice
} from './pod-bot-profile'

const bot = (needsYou: number, working: boolean | null, paused = false) => ({
  needsYou,
  working,
  paused
})

describe('a bot’s status on its profile', () => {
  it('puts what waits on you first, then work in hand, then paused, then idle', () => {
    expect(podBotStatusLabel(podBotStatus(bot(2, true)))).toBe('要確認 2 件')
    expect(podBotStatusLabel(podBotStatus(bot(0, true, true)))).toBe('取り組み中')
    expect(podBotStatusLabel(podBotStatus(bot(0, false, true)))).toBe('一時停止中')
    expect(podBotStatusLabel(podBotStatus(bot(0, false)))).toBe('待機中')
  })

  it('says so when the host did not report whether the bot is replying', () => {
    expect(podBotStatus(bot(0, null))).toEqual({ kind: 'unknown' })
    expect(podBotStatusLabel({ kind: 'unknown' })).toBe('取得できません')
  })
})

describe('the host link in words', () => {
  it('names the link’s state and path', () => {
    expect(podHostStateLabel('connected')).toBe('接続中')
    expect(podHostStateLabel('connecting')).toBe('接続処理中')
    expect(podHostStateLabel('disconnected')).toBe('切断')
    expect(podHostPathLabel('relay')).toBe('Relay（E2EE）')
    expect(podHostPathLabel('mock')).toBe('デモ（モック）')
  })
})

describe('the theme in use', () => {
  it('is the system’s until one is picked for PodChat', () => {
    expect(podThemeChoice('dark', true)).toBe('system')
    expect(podThemeChoice('dark', false)).toBe('dark')
    expect(podThemeChoice('light', false)).toBe('light')
  })
})

describe('a row’s preview line', () => {
  it('drops the Markdown marks a host left in', () => {
    expect(podPreviewLine('_ready_')).toBe('ready')
    expect(podPreviewLine('**完了**しました。`CHANGELOG.md` を確認')).toBe(
      '完了しました。CHANGELOG.md を確認'
    )
    expect(podPreviewLine('- [手順書](item:9) を参照')).toBe('手順書 を参照')
  })

  it('keeps plain words, and marks that are not emphasis', () => {
    expect(podPreviewLine('影響のあるパッケージは 3 件でした')).toBe(
      '影響のあるパッケージは 3 件でした'
    )
    expect(podPreviewLine('2 * 3 in snake_case_name')).toBe('2 * 3 in snake_case_name')
  })

  it('has no line for nothing', () => {
    expect(podPreviewLine(null)).toBeNull()
    expect(podPreviewLine('')).toBeNull()
    expect(podPreviewLine('**')).toBe('**')
  })
})
