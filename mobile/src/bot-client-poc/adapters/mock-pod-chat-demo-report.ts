// The demo host's Markdown-heavy bot: a work report shaped like the ones Orca's bots send (headings,
// bold leads, nested and task lists, code, a table, a quote and item / file links), so every
// Markdown block the chat draws has a sample. Generic on purpose: no real people or projects.
import { demoJa } from '../locales/pod-demo-ja'
import type { MockBot } from './mock-pod-chat-demo-data'

const MINUTE = 60_000

export const DEMO_REPORT = [
  '## 表示改善の報告',
  '',
  '今回は**表示の読みやすさ**を中心に直しました。**「文字が詰まって見える」**という指摘と、**（Light / Dark 両方）**の配色も確認済みです。**UI 最適化**の報告は次のとおりです。',
  '',
  '### 結論',
  '',
  '1. **読みやすさ。** 本文の行間と吹き出しの余白を整え、日本語の長文でも詰まって見えないようにしました。',
  '2. **記号の整形**：見出し・リスト・表・コードを整えて描き、`**` や `###` がそのまま出ないようにしました。',
  '3. **リンクの安全性**：外部で開くのは `https:` と `mailto:` のリンクだけです。',
  '',
  '### 変更点',
  '',
  '- 吹き出しまわり',
  '  - 内側の余白を整え、縁に文字が張り付かないようにした',
  '  - 番号を薄い灰色にし、折り返した行を本文の先頭にそろえた',
  '    - 3 段目の入れ子も崩れない',
  '- 一覧のプレビュー行から記号を除いた',
  '- ~~古い描画処理~~は削除済み',
  '',
  '#### 確認状況',
  '',
  '- [x] ユニットテスト（`vitest`）',
  '- [x] 型チェックと lint',
  '- [ ] 実機での最終確認',
  '',
  '> 補足：実機では、まだ確認していません。',
  '> エミュレータでの描画は確認済みです。',
  '',
  '| 項目 | 変更前 | 変更後 |',
  '| --- | --- | --- |',
  '| 本文 | 16px・行送り 25px | 15.5px・行送り 23px |',
  '| 吹き出しの余白 | 縦 12px・横 16px | 縦 9px・横 14px |',
  '| 話者交代の間隔 | 18px | 20px |',
  '',
  '```ts',
  'export function podLinkTarget(href: string): PodLinkTarget {',
  "  return SAFE_SCHEMES.has(schemeOf(href)) ? { kind: 'web', url: href } : { kind: 'none' } // 長い行は横にスクロール",
  '}',
  '```',
  '',
  '---',
  '',
  '詳しくは [検証メモ](item:261) と [report.md](file:///Users/demo/podchat/report.md) にまとめました。参考資料 https://example.com/docs/foo_bar_baz の `snake_case_id` や snake_case_id は斜体になりません。'
].join('\n')

const DEMO_PLAN = [
  '## 表示改善の計画',
  '',
  '1. **Markdown の整形**：見出し・リスト・表・コードを描き分ける',
  '2. **余白の調整**：本文 15.5px・行送り 23px、短い発言はピル形にする',
  '3. **一覧の整理**：プレビュー行から記号を除く',
  '',
  '> 実機での確認は最後にまとめて行います。'
].join('\n')

const FOLLOW_UP =
  '承知しました。**実機での最終確認**は明日の朝に行い、結果を [#261](item:261) に追記します。'

/** A bot whose Home Chat holds the Markdown report, a question about it and the bot's answer. */
export function demoReportBot(now: number): MockBot {
  const at = (minutesAgo: number) => now - minutesAgo * MINUTE
  const said = FOLLOW_UP
  return {
    bot: {
      id: 'report',
      name: 'Dev Report',
      homeChatId: 'report:home',
      needsYou: 0,
      working: false,
      paused: false,
      preview: said,
      lastActiveAt: at(8),
      avatarColor: '#F2A100',
      workspaceId: 'ws-report',
      createdAt: null
    },
    chats: [
      {
        thread: {
          chatId: 'report:home',
          itemsChatId: 'report:home',
          title: demoJa.home,
          home: true,
          live: 'idle',
          lastActiveAt: at(8),
          preview: said,
          closed: false
        },
        replying: false,
        messages: [
          {
            // A plan sent for review, already approved: its Markdown draws inside the card.
            kind: 'approval',
            id: 'p0',
            itemId: 'p0',
            revision: 2,
            title: demoJa.reviewPlan,
            toolName: null,
            detail: DEMO_PLAN,
            detailProse: true,
            options: [
              {
                id: 'allow',
                label: demoJa.approve,
                description: null,
                recommended: true,
                intent: 'allow'
              },
              {
                id: 'reject',
                label: demoJa.sendBack,
                description: null,
                recommended: false,
                intent: 'deny'
              }
            ],
            declineTakesFeedback: true,
            state: 'answered',
            selectedOptionId: 'allow',
            at: at(50)
          },
          {
            kind: 'text',
            id: 'p1',
            role: 'user',
            text: '表示の改善はどこまで進んだ？ 要点だけ教えて。',
            at: at(14),
            streaming: false
          },
          {
            kind: 'text',
            id: 'p2',
            role: 'assistant',
            text: DEMO_REPORT,
            at: at(12),
            streaming: false
          },
          {
            kind: 'text',
            id: 'p3',
            role: 'user',
            text: '実機の確認は明日でいい。**太字** や `code`、a_b_c は送ったとおりに見せてね。',
            at: at(9),
            streaming: false
          },
          { kind: 'text', id: 'p4', role: 'assistant', text: said, at: at(8), streaming: false }
        ]
      }
    ]
  }
}
