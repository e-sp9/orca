// The demo host's card-heavy bot: a quick exchange of short lines, a card already answered, links
// with nested bullets, an approval sent back, a plan waiting for approval and a card with two
// questions (several choices, typed words). Every state a card can be in has a sample here.
// Generic on purpose: no real people, places or products.
import { demoJa } from '../locales/pod-demo-ja'
import type { PodAskOption, PodMessage } from '../core/pod-chat-model'
import type { MockBot } from './mock-pod-chat-demo-data'

const MINUTE = 60_000

const REFERENCES = [
  '### 参考にした資料',
  '',
  '- 会場の比較：',
  '  - [example.com/venues/lakeside](https://example.com/venues/lakeside)',
  '  - [example.com/venues/station](https://example.com/venues/station)',
  '- 交通の案内：',
  '  - https://example.org/access',
  '- 問い合わせ先：[events@example.com](mailto:events@example.com)'
].join('\n')

const SCHEDULE_PLAN = [
  '## 当日の進行案',
  '',
  '1. **午前**：会場に集合し、今期のふりかえりを行う',
  '2. **午後**：来期の計画を 3 班に分かれて話し合う',
  '3. **夕方**：各班の発表と、全体のまとめ',
  '',
  '- 移動は貸切バスを使う',
  '- 雨の場合は屋内の会議室に切り替える'
].join('\n')

const choice = (id: string, label: string, description: string | null = null): PodAskOption => ({
  id,
  label,
  description,
  recommended: false,
  intent: 'neutral'
})

const decisions: PodAskOption[] = [
  { id: 'allow', label: demoJa.approve, description: null, recommended: true, intent: 'allow' },
  {
    id: 'session',
    label: demoJa.allowSession,
    description: null,
    recommended: false,
    intent: 'allow'
  },
  { id: 'reject', label: demoJa.sendBack, description: null, recommended: false, intent: 'deny' },
  choice('cancel', 'Stop')
]

/** A bot whose Home Chat walks through every card state. */
export function demoCardsBot(now: number): MockBot {
  const at = (minutesAgo: number) => now - minutesAgo * MINUTE
  const text = (
    id: string,
    role: 'user' | 'assistant',
    body: string,
    minutesAgo: number
  ): PodMessage => ({ kind: 'text', id, role, text: body, at: at(minutesAgo), streaming: false })
  const said = '夕食と集合時間を決めてください'
  return {
    bot: {
      id: 'planner',
      name: 'Event Planner',
      homeChatId: 'planner:home',
      needsYou: 0,
      working: false,
      paused: false,
      preview: said,
      lastActiveAt: at(4),
      avatarColor: '#3D7BFF',
      workspaceId: 'ws-planner',
      createdAt: null
    },
    chats: [
      {
        thread: {
          chatId: 'planner:home',
          itemsChatId: 'planner:home',
          title: demoJa.home,
          home: true,
          live: 'needs-you',
          lastActiveAt: at(4),
          preview: said,
          closed: false
        },
        replying: false,
        messages: [
          text('e1', 'user', 'やあ', 96),
          text('e2', 'assistant', 'こんにちは。', 96),
          text('e3', 'user', '来月の合宿、準備は進んでる？', 95),
          text(
            'e4',
            'assistant',
            'はい。会場の候補を 3 件に絞り、日程の案もできています。まず会場を決めましょう。',
            95
          ),
          {
            kind: 'ask',
            id: 'e5',
            itemId: 'e5',
            revision: 2,
            state: 'answered',
            answered: { venue: ['lake'] },
            at: at(94),
            questions: [
              {
                id: 'venue',
                question: '会場はどれにしますか？',
                header: null,
                multiSelect: false,
                allowsFreeText: false,
                skippable: false,
                options: [
                  choice('lake', '湖畔のロッジ', '定員 30 名。駅から送迎あり'),
                  choice('station', '駅前の会議室', '定員 20 名。改札から徒歩 3 分'),
                  choice('online', 'オンライン開催')
                ]
              }
            ]
          },
          text('e6', 'user', '了解', 93),
          text('e7', 'assistant', REFERENCES, 92),
          {
            kind: 'approval',
            id: 'e8',
            itemId: 'e8',
            revision: 2,
            title: demoJa.reserveLodge,
            toolName: 'mail send',
            detail: null,
            detailProse: false,
            options: decisions,
            declineTakesFeedback: true,
            state: 'answered',
            selectedOptionId: 'reject',
            feedback:
              '人数が決まってから送ってください。送迎を希望する人の人数と到着時刻も確認し、集合時刻が決まり次第、会場に伝えてください。',
            at: at(60)
          },
          text('e9', 'assistant', '承知しました。人数が決まるまで保留にします。', 59),
          {
            kind: 'approval',
            id: 'e10',
            itemId: 'e10',
            revision: 1,
            title: demoJa.reviewTrip,
            toolName: null,
            description: demoJa.tripPlan,
            detail: SCHEDULE_PLAN,
            detailProse: true,
            options: decisions,
            declineTakesFeedback: true,
            state: 'pending',
            selectedOptionId: null,
            at: at(12)
          },
          {
            kind: 'ask',
            id: 'e11',
            itemId: 'e11',
            revision: 1,
            state: 'pending',
            answered: {},
            at: at(4),
            questions: [
              {
                id: 'dinner',
                question: '夕食で用意するものを選んでください',
                header: '複数選べます',
                multiSelect: true,
                allowsFreeText: true,
                skippable: false,
                options: [
                  choice('japanese', '和食'),
                  choice('western', '洋食'),
                  choice('vegetarian', 'ベジタリアン対応')
                ]
              },
              {
                id: 'meet',
                question: '集合時間はどうしますか？',
                header: null,
                multiSelect: false,
                allowsFreeText: true,
                skippable: false,
                options: [choice('nine', '9:00'), choice('ten', '10:00')]
              }
            ]
          }
        ]
      }
    ]
  }
}
