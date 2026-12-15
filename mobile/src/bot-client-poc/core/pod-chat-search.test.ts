import { describe, expect, it } from 'vitest'
import type { PodMessage } from './pod-chat-model'
import {
  podChatSearchHits,
  podSearchableText,
  podSearchCount,
  podSearchIndex,
  podSearchStep
} from './pod-chat-search'

const text = (id: string, role: 'user' | 'assistant', body: string): PodMessage => ({
  kind: 'text',
  id,
  role,
  text: body,
  at: 0,
  streaming: false
})

const ask: PodMessage = {
  kind: 'ask',
  id: 'ask',
  itemId: 'ask',
  revision: 1,
  state: 'pending',
  answered: {},
  at: 0,
  questions: [
    {
      id: 'q1',
      question: '次に**どの確認**から進めますか？',
      header: 'Release',
      multiSelect: false,
      allowsFreeText: false,
      skippable: false,
      options: [
        { id: 'a', label: 'E2E を流す', description: null, recommended: true, intent: 'neutral' }
      ]
    }
  ]
}

const approval: PodMessage = {
  kind: 'approval',
  id: 'approval',
  itemId: 'approval',
  revision: 1,
  title: 'Pull Request を作成する',
  toolName: 'gh pr create',
  detail: 'feat(nav): hidden detail',
  detailProse: false,
  options: [],
  declineTakesFeedback: false,
  state: 'pending',
  selectedOptionId: null,
  at: 0
}

const itemAsk: PodMessage = {
  kind: 'item-ask',
  id: 'item',
  itemUid: 'u1',
  itemNumber: 12,
  itemTitle: 'ステージング DB の移行',
  chatId: 'c1',
  askId: 'e1',
  context: null,
  lines: [],
  openLines: [0],
  questions: [
    {
      id: '0',
      question: 'いつ実行しますか？',
      header: null,
      multiSelect: false,
      allowsFreeText: true,
      skippable: false,
      options: []
    }
  ],
  images: [],
  state: 'pending',
  answered: {},
  at: 0
}

const messages: PodMessage[] = [
  text('m1', 'assistant', '**E2E テスト**の結果は [レポート](https://example.com/e2e-hidden) です'),
  text('m2', 'user', 'e2e はいつ終わる？'),
  { kind: 'visual', id: 'v1', file: 'release-checklist.html', title: 'チェックリスト', at: 0 },
  { kind: 'image', id: 'i1', role: 'assistant', path: '/demo/e2e.png', previewUri: null, at: 0 },
  ask,
  approval,
  itemAsk
]

describe('searching inside a chat', () => {
  it('finds a query whatever its letter case or width, in the chat’s order', () => {
    expect(podChatSearchHits(messages, 'e2e')).toEqual(['m1', 'm2'])
    expect(podChatSearchHits(messages, 'Ｅ２Ｅ')).toEqual(['m1', 'm2'])
    expect(podChatSearchHits(messages, '  テスト ')).toEqual(['m1'])
  })

  it('reads a bot’s words as drawn: marks and link targets never match', () => {
    expect(podSearchableText(messages[0]!)).toBe('E2E テストの結果は レポート です')
    expect(podChatSearchHits(messages, '**')).toEqual([])
    expect(podChatSearchHits(messages, 'e2e-hidden')).toEqual([])
    // What you typed is searched as typed.
    expect(podChatSearchHits([text('u', 'user', '**そのまま**')], '**')).toEqual(['u'])
  })

  it('searches rendered strike text and headers, preserving literal code', () => {
    const rows = [
      text('strike', 'assistant', '~~期限~~は金曜、`_ready_`'),
      {
        ...ask,
        questions: [{ ...ask.questions[0]!, header: '[見出し](https://example.com/hidden)' }]
      }
    ]
    expect(podChatSearchHits(rows, '期限は金曜')).toEqual(['strike'])
    expect(podChatSearchHits(rows, '_ready_')).toEqual(['strike'])
    expect(podChatSearchHits(rows, '見出し')).toEqual(['ask'])
    expect(podChatSearchHits(rows, 'hidden')).toEqual([])
  })

  it('reads a card’s headings, not its choices or command', () => {
    expect(podChatSearchHits(messages, 'どの確認')).toEqual(['ask'])
    expect(podChatSearchHits(messages, 'release')).toEqual(['v1', 'ask'])
    expect(podChatSearchHits(messages, 'pull request')).toEqual(['approval'])
    expect(podChatSearchHits(messages, '#12')).toEqual(['item'])
    expect(podChatSearchHits(messages, 'いつ実行')).toEqual(['item'])
    expect(podChatSearchHits(messages, 'チェックリスト')).toEqual(['v1'])
    expect(podChatSearchHits(messages, 'hidden detail')).toEqual([])
    expect(podChatSearchHits(messages, 'E2E を流す')).toEqual([])
  })

  it('has no hits for an empty query', () => {
    expect(podChatSearchHits(messages, '')).toEqual([])
    expect(podChatSearchHits(messages, '   ')).toEqual([])
  })
})

describe('moving between hits', () => {
  it('starts at the newest hit and keeps the one the reader moved to', () => {
    expect(podSearchIndex(['a', 'b', 'c'], null)).toBe(2)
    expect(podSearchIndex(['a', 'b', 'c'], 'a')).toBe(0)
    // The hit left the results (the query changed): back to the newest.
    expect(podSearchIndex(['b', 'c'], 'a')).toBe(1)
    expect(podSearchIndex([], 'a')).toBe(-1)
  })

  it('steps round the ends', () => {
    expect(podSearchStep(3, 2, 1)).toBe(0)
    expect(podSearchStep(3, 0, -1)).toBe(2)
    expect(podSearchStep(3, 1, -1)).toBe(0)
    expect(podSearchStep(1, 0, 1)).toBe(0)
    expect(podSearchStep(0, -1, 1)).toBe(-1)
  })

  it('counts from the top', () => {
    expect(podSearchCount(0, 3)).toBe('1 / 3')
    expect(podSearchCount(2, 3)).toBe('3 / 3')
    expect(podSearchCount(-1, 0)).toBe('0 / 0')
  })
})

it('refreshes the search terms when a streaming update replaces a row with the same id', () => {
  const draft = text('same', 'assistant', '**古い**見出し')
  const revised = text('same', 'assistant', '新しい見出し')
  expect(podChatSearchHits([draft], '古い見出し')).toEqual(['same'])
  expect(podChatSearchHits([revised], '古い')).toEqual([])
  expect(podChatSearchHits([revised], '新しい')).toEqual(['same'])
})
