import { describe, expect, it } from 'vitest'
import {
  POD_USAGE_OTHER_STALE_MS,
  POD_USAGE_SWITCH_FAILURE_TEXT,
  podUsageAccountNote,
  podUsageAccountSpeech,
  podUsageAccountSummary,
  podUsageAccountTitle,
  podUsageRosterMark,
  podUsageSwitchQuestion,
  podUsageSwitchedText,
  podUsageWantsStaleRead
} from './pod-usage-accounts'
import type {
  PodUsageAccount,
  PodUsageGroup,
  PodUsageReadingView,
  PodUsageSnapshot
} from './pod-usage-model'

const NOW = new Date(2026, 11, 12, 16, 40).getTime()
const MINUTE = 60_000
const HOUR = 60 * MINUTE

function claudeGroups(session: number, weekly: number, fable: number): PodUsageGroup[] {
  const later = NOW + 2 * HOUR
  return [
    {
      id: 'main',
      windows: [
        {
          id: 'main:five-hour',
          kind: 'five-hour',
          usedPercent: session,
          resetsAt: later,
          windowMinutes: 300
        },
        {
          id: 'main:weekly',
          kind: 'weekly',
          usedPercent: weekly,
          resetsAt: later,
          windowMinutes: 10_080
        },
        {
          id: 'main:fable-weekly',
          kind: 'fable-weekly',
          usedPercent: fable,
          resetsAt: later,
          windowMinutes: 10_080
        }
      ]
    }
  ]
}

function reading(extra: Partial<PodUsageReadingView> = {}): PodUsageReadingView {
  return {
    state: 'ready',
    groups: claudeGroups(12, 40, 8),
    issue: null,
    updatedAt: NOW - MINUTE,
    resetCredits: null,
    ...extra
  }
}

function account(extra: Partial<PodUsageAccount> = {}): PodUsageAccount {
  return {
    key: 'login-1',
    kind: 'saved',
    name: '個人',
    detail: 'personal@example.test',
    active: false,
    blocked: null,
    reading: reading(),
    ...extra
  }
}

const texts = (value: PodUsageAccount) =>
  podUsageAccountSummary(value, NOW).parts.map((part) => part.text)

describe('a login’s summary', () => {
  it('reads each window’s share in one line, Fable as Fable', () => {
    expect(texts(account())).toEqual(['5時間 12% 使用', '・ 週次 40% 使用', '・ Fable 8% 使用'])
    expect(podUsageAccountSummary(account(), NOW).speech).toBe(
      '5時間 12パーセント使用、週次 40パーセント使用、Fable 8パーセント使用'
    )
  })

  it('marks a window running low and one used up in words, not colour alone', () => {
    const summary = podUsageAccountSummary(
      account({ reading: reading({ groups: claudeGroups(86, 100, 8) }) }),
      NOW
    )
    expect(summary.parts).toEqual([
      { text: '5時間 86% 使用 残りわずか', tone: 'warning' },
      { text: '・ 週次 100% 使用 上限到達', tone: 'limit' },
      { text: '・ Fable 8% 使用', tone: 'normal' }
    ])
  })

  it('says when a kept reading was taken: a waiting login, or one half an hour old', () => {
    const waiting = account({
      reading: reading({ issue: 'waiting', updatedAt: new Date(2026, 11, 12, 14, 20).getTime() })
    })
    expect(texts(waiting).at(-1)).toBe('・ 14:20 時点')
    expect(texts(account({ reading: reading({ updatedAt: NOW - 31 * MINUTE }) })).at(-1)).toBe(
      '・ 16:09 時点'
    )
    expect(texts(account()).some((text) => text.includes('時点'))).toBe(false)
  })

  it.each([
    [reading({ state: 'unread', groups: [], updatedAt: null }), '未取得（次に動くと更新）'],
    [
      reading({ state: 'failed', groups: [], issue: 'waiting', updatedAt: null }),
      '未取得（次に動くと更新）'
    ],
    [reading({ state: 'loading', groups: [], updatedAt: null }), '読み込み中…'],
    [reading({ state: 'failed', groups: [], issue: 'network' }), '取得できません'],
    [reading({ state: 'failed', groups: [], issue: 'sign-in' }), 'サインインが必要です']
  ])('says a login without numbers in a few words (%#)', (view, words) => {
    expect(texts(account({ reading: view }))).toEqual([words])
  })

  it('never shows numbers for a login that needs a sign-in or shares another’s', () => {
    expect(texts(account({ blocked: 'needs-sign-in' }))).toEqual(['サインインが必要です'])
    expect(texts(account({ blocked: 'shared' }))).toEqual(['システム既定と同じログインです'])
    expect(texts(account({ blocked: 'shared', kind: 'system-default' }))).toEqual([
      '使用中のアカウントと同じログインです'
    ])
  })

  it('shows a side window (Gemini’s Claude・GPT 枠) only when it runs low', () => {
    const groups: PodUsageGroup[] = [
      {
        id: 'gemini-models',
        windows: [
          {
            id: 'gemini-models:five-hour',
            kind: 'five-hour',
            usedPercent: 6,
            resetsAt: NOW + HOUR,
            windowMinutes: 300
          }
        ]
      },
      {
        id: 'third-party',
        windows: [
          {
            id: 'third-party:weekly',
            kind: 'weekly',
            usedPercent: 92,
            resetsAt: NOW + HOUR,
            windowMinutes: 10_080
          }
        ]
      }
    ]
    expect(texts(account({ reading: reading({ groups }) }))).toEqual([
      '5時間 6% 使用',
      '・ ほかの枠 残りわずか'
    ])
  })
})

describe('an opened row', () => {
  it('tells a waiting login from one that needs a sign-in', () => {
    const waitingEmpty = account({
      reading: reading({ state: 'failed', groups: [], issue: 'waiting', updatedAt: null })
    })
    expect(podUsageAccountNote(waitingEmpty, NOW)).toBe(
      'このアカウントが次に動くと使用量が更新されます'
    )
    const waitingKept = account({
      reading: reading({ issue: 'waiting', updatedAt: new Date(2026, 11, 12, 14, 20).getTime() })
    })
    expect(podUsageAccountNote(waitingKept, NOW)).toBe(
      '14:20 時点の値です。次にこのアカウントが動くと更新されます'
    )
    expect(podUsageAccountNote(account({ blocked: 'needs-sign-in' }), NOW)).toBe(
      '接続先の PC でサインインし直すと選べます'
    )
    expect(podUsageAccountNote(account(), NOW)).toBeNull()
    expect(podUsageAccountNote(account({ blocked: 'same-name' }), NOW)).toBe(
      '接続先の PC で名前を付けて区別すると選べます'
    )
    expect(texts(account({ blocked: 'same-name' }))).toEqual(['同じ名前のアカウントがあります'])
  })

  it('reads its row with whose it is', () => {
    expect(podUsageAccountSpeech('claude', account(), '個人', NOW)).toBe(
      'Claude、ほかのアカウント、個人。5時間 12パーセント使用、週次 40パーセント使用、Fable 8パーセント使用'
    )
  })
})

describe('a login’s title', () => {
  it('is its name, with its second line where another login goes by the same name', () => {
    const work = account({ key: 'a', name: '仕事', detail: 'a@example.test' })
    const other = account({ key: 'b', name: '仕事', detail: 'b@example.test' })
    const personal = account({ key: 'c', name: '個人', detail: 'c@example.test' })
    expect(podUsageAccountTitle(personal, [work, other, personal])).toBe('個人')
    expect(podUsageAccountTitle(work, [work, other, personal])).toBe('仕事（a@example.test）')
    // The one in use counts too, and a name differing only in case is the same name.
    const inUse = account({ key: 'd', name: '個人', detail: 'd@example.test', active: true })
    expect(podUsageAccountTitle({ ...personal, name: '個人' }, [inUse, personal])).toBe(
      '個人（c@example.test）'
    )
    expect(
      podUsageAccountTitle(account({ key: 'e', name: 'Work', detail: null }), [
        account({ key: 'f', name: 'work' }),
        account({ key: 'e', name: 'Work', detail: null })
      ])
    ).toBe('Work')
  })
})

describe('a switch', () => {
  it('asks with what it changes, where, and what it may stop or restart on the PC', () => {
    expect(podUsageSwitchQuestion('claude', '個人')).toBe(
      'この接続先の Claude を「個人」に切り替えますか？接続先の PC で開いている Claude のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。PC 側の設定によっては実行中の Claude ターミナルが再起動され、進行中のサインインは中断される場合があります。'
    )
    expect(podUsageSwitchQuestion('chatgpt', 'work@example.test')).toBe(
      'この接続先の ChatGPT を「work@example.test」に切り替えますか？接続先の PC で開いている ChatGPT のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。進行中のサインインは中断される場合があります。'
    )
    expect(podUsageSwitchQuestion('gemini', 'g@example.test')).toBe(
      'この接続先の Gemini を「g@example.test」に切り替えますか？接続先の PC で開いている Gemini のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。PC 側の設定によっては実行中のターミナルが再起動される場合があり、認証の確認が求められることがあります。'
    )
    expect(podUsageSwitchedText('claude')).toBe('Claude のアカウントを切り替えました')
  })

  it('says chats already open on the PC take it from their next send, for every provider (Astra m1)', () => {
    for (const [provider, name] of [
      ['claude', 'Claude'],
      ['chatgpt', 'ChatGPT'],
      ['gemini', 'Gemini']
    ] as const) {
      expect(podUsageSwitchQuestion(provider, '個人')).toContain(
        `接続先の PC で開いている ${name} のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。`
      )
    }
  })

  it('says an unknown result as unknown, and every failure in PodChat’s words', () => {
    expect(POD_USAGE_SWITCH_FAILURE_TEXT['unknown-result']).toBe(
      '切り替え結果を確認できませんでした'
    )
    expect(Object.values(POD_USAGE_SWITCH_FAILURE_TEXT).join('')).not.toMatch(/[A-Za-z]{4,}/)
  })

  it('marks what a question relies on: who is in use, listed, named or can be picked, not numbers', () => {
    const list = {
      switchable: true,
      held: false,
      checkFailed: false,
      revision: 1,
      list: [account({ active: true }), account({ key: 'login-2' })]
    }
    const mark = podUsageRosterMark(list)
    const renumbered = {
      ...list,
      list: list.list.map((each) => ({
        ...each,
        reading: reading({ groups: claudeGroups(50, 50, 50) })
      }))
    }
    expect(podUsageRosterMark(renumbered)).toBe(mark)
    const moved = {
      ...list,
      list: list.list.map((each) => ({ ...each, active: each.key === 'login-2' }))
    }
    expect(podUsageRosterMark(moved)).not.toBe(mark)
    expect(podUsageRosterMark({ ...list, list: [list.list[0]] })).not.toBe(mark)
    expect(
      podUsageRosterMark({ ...list, list: [list.list[0], { ...list.list[1], name: '仕事' }] })
    ).not.toBe(mark)
    expect(
      podUsageRosterMark({
        ...list,
        list: [list.list[0], { ...list.list[1], blocked: 'needs-sign-in' }]
      })
    ).not.toBe(mark)
  })
})

describe('the read when the sheet opens', () => {
  const usage = (others: PodUsageAccount[]): PodUsageSnapshot => ({
    providers: [
      {
        id: 'claude',
        ...reading(),
        accounts: {
          switchable: true,
          held: false,
          checkFailed: false,
          revision: 1,
          list: [account({ active: true }), ...others]
        }
      }
    ]
  })

  it('is wanted for another login unread or a few minutes old, never for one that can’t be picked', () => {
    expect(podUsageWantsStaleRead(usage([account()]), NOW)).toBe(false)
    expect(
      podUsageWantsStaleRead(
        usage([account({ reading: reading({ updatedAt: NOW - POD_USAGE_OTHER_STALE_MS - 1 }) })]),
        NOW
      )
    ).toBe(true)
    expect(
      podUsageWantsStaleRead(
        usage([account({ reading: reading({ state: 'unread', groups: [], updatedAt: null }) })]),
        NOW
      )
    ).toBe(true)
    expect(
      podUsageWantsStaleRead(
        usage([account({ blocked: 'needs-sign-in', reading: reading({ updatedAt: null }) })]),
        NOW
      )
    ).toBe(false)
    expect(podUsageWantsStaleRead(null, NOW)).toBe(false)
  })
})
