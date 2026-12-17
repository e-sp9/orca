import { describe, expect, it } from 'vitest'
import { podUsageAccountSummary } from './pod-usage-accounts'
import {
  podUsageAlert,
  podUsageButtonLabel,
  podUsageDot,
  podUsageLengthLabel,
  podUsageOldestUpdate,
  podUsageRowView,
  podUsageShownPercent,
  podUsageTone
} from './pod-usage'
import type { PodUsageProvider, PodUsageSnapshot, PodUsageWindow } from './pod-usage-model'

const NOW = new Date(2026, 11, 12, 12, 40).getTime()
const HOUR = 3_600_000

function window(
  id: string,
  usedPercent: number,
  resetsAt: number | null = NOW + HOUR
): PodUsageWindow {
  const [, kind] = id.split(':')
  return {
    id,
    kind: kind === 'weekly' ? 'weekly' : kind === 'fable-weekly' ? 'fable-weekly' : 'five-hour',
    usedPercent,
    resetsAt,
    windowMinutes: 300
  }
}

function provider(
  id: PodUsageProvider['id'],
  groups: PodUsageProvider['groups'],
  state: PodUsageProvider['state'] = 'ready'
): PodUsageProvider {
  return { id, state, groups, issue: null, updatedAt: NOW, resetCredits: null }
}

function snapshot(...providers: PodUsageProvider[]): PodUsageSnapshot {
  return { providers }
}

describe('the shown share', () => {
  it.each([
    [0, 0],
    [0.4, 1],
    [1.5, 2],
    [79.4, 79],
    [79.6, 80],
    [99.4, 99],
    [99.6, 99],
    [100, 100],
    [Number.NaN, 0]
  ])('%s%% used shows as %s%%', (used, shown) => {
    expect(podUsageShownPercent(used)).toBe(shown)
  })

  it('takes its tone from the share shown, so the number and its colour agree', () => {
    expect(podUsageTone(79.4)).toBe('normal')
    expect(podUsageTone(79.6)).toBe('warning')
    expect(podUsageTone(80)).toBe('warning')
    expect(podUsageTone(99.6)).toBe('warning')
    expect(podUsageTone(100)).toBe('limit')
  })
})

describe('a window length PodChat has no name for', () => {
  it.each([
    [0, '期間不明'],
    [300, '5時間'],
    [10_080, '週次'],
    [1440, '1日'],
    [180, '3時間'],
    [45, '45分']
  ])('%s minutes reads %s', (minutes, label) => {
    expect(podUsageLengthLabel(minutes)).toBe(label)
  })
})

describe('the usage button', () => {
  it('stays quiet while every window is under 80%', () => {
    const alert = podUsageAlert(
      snapshot(provider('claude', [{ id: 'main', windows: [window('main:five-hour', 79.4)] }])),
      NOW
    )
    expect(alert.level).toBe('none')
    expect(podUsageDot(alert, new Set())).toBe('none')
    expect(podUsageButtonLabel(alert)).toBe('使用量とリミット')
  })

  it('turns red for a main-line window at its limit, and stays red once seen', () => {
    const alert = podUsageAlert(
      snapshot(
        provider('claude', [{ id: 'main', windows: [window('main:five-hour', 100)] }]),
        provider('chatgpt', [{ id: 'main', windows: [window('main:weekly', 85)] }])
      ),
      NOW
    )
    expect(alert.level).toBe('limit')
    expect(podUsageDot(alert, new Set(alert.warnings))).toBe('limit')
    expect(podUsageButtonLabel(alert)).toBe(
      '使用量とリミット。Claude の 5時間枠が上限に達しています'
    )
  })

  it('counts Gemini models as the main line, and the Claude・GPT side windows only as low', () => {
    const side = podUsageAlert(
      snapshot(
        provider('gemini', [
          { id: 'gemini-models', windows: [window('gemini-models:weekly', 40)] },
          { id: 'third-party', windows: [window('third-party:weekly', 100)] }
        ])
      ),
      NOW
    )
    expect(side.level).toBe('warning')
    expect(side.warnings).toEqual(['gemini:third-party:weekly:limit'])
    const own = podUsageAlert(
      snapshot(
        provider('gemini', [
          { id: 'gemini-models', windows: [window('gemini-models:weekly', 100)] }
        ])
      ),
      NOW
    )
    expect(own.level).toBe('limit')
    expect(podUsageButtonLabel(own)).toContain('Gemini の Gemini モデル・週次枠')
  })

  it('drops the orange dot once seen, and shows it again for another window or a worse tone', () => {
    const first = podUsageAlert(
      snapshot(provider('claude', [{ id: 'main', windows: [window('main:weekly', 86)] }])),
      NOW
    )
    expect(podUsageDot(first, new Set())).toBe('warning')
    expect(podUsageButtonLabel(first)).toBe('使用量とリミット。残りわずかな枠が 1 件あります')
    const seen = new Set(first.warnings)
    expect(podUsageDot(first, seen)).toBe('none')
    const another = podUsageAlert(
      snapshot(
        provider('claude', [
          { id: 'main', windows: [window('main:weekly', 86), window('main:five-hour', 81)] }
        ])
      ),
      NOW
    )
    expect(podUsageDot(another, seen)).toBe('warning')
    const sideFull = podUsageAlert(
      snapshot(
        provider('gemini', [{ id: 'third-party', windows: [window('third-party:weekly', 82)] }])
      ),
      NOW
    )
    const sideSeen = new Set(sideFull.warnings)
    const sideWorse = podUsageAlert(
      snapshot(
        provider('gemini', [{ id: 'third-party', windows: [window('third-party:weekly', 100)] }])
      ),
      NOW
    )
    expect(podUsageDot(sideWorse, sideSeen)).toBe('warning')
  })

  it('keeps what was seen of one login from hiding the same window of the next one in use', () => {
    const work = podUsageAlert(
      snapshot({
        ...provider('claude', [{ id: 'main', windows: [window('main:weekly', 86)] }]),
        activeMark: 'work'
      }),
      NOW
    )
    const seen = new Set(work.warnings)
    expect(podUsageDot(work, seen)).toBe('none')
    const personal = podUsageAlert(
      snapshot({
        ...provider('claude', [{ id: 'main', windows: [window('main:weekly', 86)] }]),
        activeMark: 'personal'
      }),
      NOW
    )
    expect(podUsageDot(personal, seen)).toBe('warning')
    // Only the login in use counts: other logins running low show in the sheet alone.
    const others = podUsageAlert(
      snapshot({
        ...provider('claude', [{ id: 'main', windows: [window('main:weekly', 10)] }]),
        activeMark: 'work',
        accounts: {
          switchable: true,
          held: false,
          checkFailed: false,
          revision: 1,
          list: [
            {
              key: 'login-2',
              kind: 'saved',
              name: '個人',
              detail: null,
              active: false,
              blocked: null,
              reading: {
                state: 'ready',
                groups: [{ id: 'main', windows: [window('main:weekly', 100)] }],
                issue: null,
                updatedAt: NOW,
                resetCredits: null
              }
            }
          ]
        }
      }),
      NOW
    )
    expect(others.level).toBe('none')
  })

  it('leaves out windows past their reset and providers with nothing that stands', () => {
    const alert = podUsageAlert(
      snapshot(
        provider('claude', [{ id: 'main', windows: [window('main:five-hour', 100, NOW - 1)] }]),
        provider('chatgpt', [{ id: 'main', windows: [window('main:weekly', 100)] }], 'loading'),
        provider('gemini', [], 'not-set-up')
      ),
      NOW
    )
    expect(alert).toEqual({ level: 'none', warnings: [], limits: [] })
    expect(podUsageAlert(null, NOW).level).toBe('none')
  })

  it('names at most two limits and counts the rest', () => {
    const alert = podUsageAlert(
      snapshot(
        provider('claude', [
          {
            id: 'main',
            windows: [
              window('main:five-hour', 100),
              window('main:weekly', 100),
              window('main:fable-weekly', 100)
            ]
          }
        ])
      ),
      NOW
    )
    expect(podUsageButtonLabel(alert)).toBe(
      '使用量とリミット。Claude の 5時間枠、Claude の 週次枠ほか 1 件が上限に達しています'
    )
  })
})

describe('a usage row', () => {
  it('reads as one sentence with its share used, what is left and its reset', () => {
    const row = podUsageRowView(
      'gemini',
      'third-party',
      window('third-party:weekly', 82, new Date(2026, 11, 19, 3, 47).getTime()),
      NOW
    )
    expect(row).toMatchObject({ label: '週次', shown: 82, remaining: 18, tone: 'warning' })
    expect(row.reset).toBe('12/19（土）03:47 リセット')
    expect(row.speech).toBe(
      'Gemini、Claude・GPT 枠、週次。82パーセント使用、残り18パーセント、残りわずか。12月19日土曜3時47分にリセット'
    )
  })

  it('says 回復 for a window at its limit', () => {
    const row = podUsageRowView(
      'claude',
      'main',
      window('main:five-hour', 100, NOW + 80 * 60_000),
      NOW
    )
    expect(row.reset).toBe('14:00 に回復（あと 1時間20分）')
    expect(row.speech).toContain('上限到達')
  })

  it('shows a warning until the reset and restores usage when a new reading arrives', () => {
    const previous = window('main:five-hour', 92, NOW)
    const before = podUsageRowView('claude', 'main', previous, NOW - 1)
    expect(before).toMatchObject({ label: '5時間', shown: 92, remaining: 8, tone: 'warning' })
    expect(before.speech).toContain('92パーセント使用、残り8パーセント、残りわずか')

    expect(podUsageRowView('claude', 'main', previous, NOW)).toEqual({
      label: '5時間',
      awaitingUpdate: true,
      reset: '更新待ち',
      speech: 'Claude、5時間。更新待ち'
    })

    const next = { ...previous, usedPercent: 12, resetsAt: NOW + HOUR }
    const updated = podUsageRowView('claude', 'main', next, NOW + 1)
    expect(updated).toMatchObject({ label: '5時間', shown: 12, remaining: 88, tone: 'normal' })
    expect(updated.speech).toContain('12パーセント使用、残り88パーセント')
  })
})

it.each([
  { resetsAt: Number.NaN, now: NOW, reset: 'リセット時刻未定' },
  { resetsAt: Infinity, now: NOW, reset: 'リセット時刻未定' },
  { resetsAt: -Infinity, now: NOW, reset: 'リセット時刻未定' },
  { resetsAt: 8.64e15 + 1, now: NOW, reset: 'リセット時刻未定' },
  { resetsAt: -8.64e15 - 1, now: NOW, reset: 'リセット時刻未定' },
  { resetsAt: 8.64e15, now: 8.64e15, reset: '更新待ち' },
  { resetsAt: NOW - HOUR, now: NOW, reset: '更新待ち' },
  { resetsAt: NOW + HOUR, now: NOW, reset: '13:40 に回復（あと 1時間）' }
])(
  'handles reset time $resetsAt consistently across usage displays',
  ({ resetsAt, now, reset }) => {
    const readingWindow = window('main:five-hour', 100, resetsAt)
    const reading = {
      ...provider('claude', [{ id: 'main', windows: [readingWindow] }]),
      updatedAt: now
    }
    const row = podUsageRowView('claude', 'main', readingWindow, now)
    const button = podUsageAlert(snapshot(reading), now)
    const summary = podUsageAccountSummary({ blocked: null, kind: 'saved', reading }, now)
    const passed = reset === '更新待ち'

    expect({ row, button: button.level, summary: summary.parts }).toMatchObject({
      row: passed ? { awaitingUpdate: true, reset } : { awaitingUpdate: false, reset, shown: 100 },
      button: passed ? 'none' : 'limit',
      summary: passed
        ? [{ text: '5時間 更新待ち', tone: 'quiet' }]
        : [{ text: '5時間 100% 使用 上限到達', tone: 'limit' }]
    })
  }
)

it('dates the footer by the oldest reading shown', () => {
  const usage = snapshot(
    { ...provider('claude', [{ id: 'main', windows: [window('main:weekly', 10)] }]), updatedAt: 5 },
    {
      ...provider('chatgpt', [{ id: 'main', windows: [window('main:weekly', 10)] }]),
      updatedAt: 3
    },
    { ...provider('gemini', [], 'not-set-up'), updatedAt: 1 }
  )
  expect(podUsageOldestUpdate(usage)).toBe(3)
  expect(podUsageOldestUpdate(null)).toBeNull()
})
