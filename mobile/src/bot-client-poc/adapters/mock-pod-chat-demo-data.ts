// The demo host's bots and chats. Generic on purpose: no real people, projects or products.
import type { PodBot, PodMessage, PodThread } from '../core/pod-chat-model'

export type MockChat = { thread: PodThread; messages: PodMessage[]; replying: boolean }
export type MockBot = { bot: PodBot; chats: MockChat[] }

const MINUTE = 60_000

export function demoBots(now: number): MockBot[] {
  const at = (minutesAgo: number) => now - minutesAgo * MINUTE
  const text = (
    id: string,
    role: 'user' | 'assistant',
    body: string,
    minutesAgo: number
  ): PodMessage => ({ kind: 'text', id, role, text: body, at: at(minutesAgo), streaming: false })
  const home = (botId: string, minutesAgo: number, preview: string): PodThread => ({
    chatId: `${botId}:home`,
    title: 'Home',
    home: true,
    live: 'idle',
    lastActiveAt: at(minutesAgo),
    preview,
    closed: false
  })
  const bot = (
    id: string,
    name: string,
    avatarColor: string,
    minutesAgo: number,
    preview: string,
    extra: Partial<PodBot> = {}
  ): PodBot => ({
    id,
    name,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview,
    lastActiveAt: at(minutesAgo),
    avatarColor,
    ...extra
  })
  return [
    {
      bot: bot(
        'release',
        'Release Manager',
        '#141414',
        2,
        'リリース前チェックの進め方を確認させてください',
        {
          needsYou: 1
        }
      ),
      chats: [
        {
          thread: {
            ...home('release', 2, 'リリース前チェックの進め方を確認させてください'),
            live: 'needs-you'
          },
          replying: false,
          messages: [
            text(
              'r1',
              'assistant',
              'おはようございます。今日アクションが必要な項目を 2 件に絞りました。\n1. ステージング環境の最終確認\n2. 変更履歴の公開文面',
              40
            ),
            {
              kind: 'visual',
              id: 'r1v',
              file: 'release-checklist.html',
              title: 'リリース前チェックリスト v2',
              at: at(40)
            },
            text('r2', 'user', 'チェックリストを見たよ。次は何から進める？', 6),
            {
              kind: 'ask',
              id: 'r3',
              itemId: 'r3',
              revision: 1,
              state: 'pending',
              answered: {},
              at: at(2),
              questions: [
                {
                  id: 'q1',
                  question: '次にどの確認から進めますか？',
                  header: null,
                  multiSelect: false,
                  allowsFreeText: false,
                  skippable: false,
                  options: [
                    {
                      id: 'a',
                      label: 'ステージングで E2E テストを流す',
                      description: null,
                      recommended: true,
                      intent: 'neutral'
                    },
                    {
                      id: 'b',
                      label: '変更履歴の文面を先に固める',
                      description: null,
                      recommended: false,
                      intent: 'neutral'
                    },
                    {
                      id: 'c',
                      label: '今日は保留して明日まとめて確認',
                      description: null,
                      recommended: false,
                      intent: 'neutral'
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          thread: {
            chatId: 'release:t2',
            title: '依存パッケージ更新の影響調査',
            home: false,
            live: 'idle',
            lastActiveAt: at(60 * 20),
            preview: '影響のあるパッケージは 3 件でした',
            closed: false
          },
          replying: false,
          messages: [
            text(
              'rt1',
              'assistant',
              '影響のあるパッケージは 3 件でした。詳細はチェックリストに追記済みです。',
              60 * 20
            )
          ]
        }
      ]
    },
    {
      bot: bot(
        'design',
        'Design Review',
        '#c97a2b',
        25,
        '要確認: ナビゲーション変更の PR を承認してください',
        {
          needsYou: 1
        }
      ),
      chats: [
        {
          thread: {
            ...home('design', 25, '要確認: ナビゲーション変更の PR を承認してください'),
            live: 'needs-you'
          },
          replying: false,
          messages: [
            text(
              'd1',
              'assistant',
              '目次の折りたたみ改善の PR を作成し、テストとビルドが通っています。UI が変わるため承認待ちです。',
              26
            ),
            {
              kind: 'approval',
              id: 'd2',
              itemId: 'd2',
              revision: 1,
              title: 'Pull Request を作成して公開する',
              toolName: 'gh pr create',
              detail:
                'feat(nav): モバイル目次を折りたたみ式に変更\n対象: main ・ lint / test / build 通過',
              declineTakesFeedback: true,
              state: 'pending',
              selectedOptionId: null,
              at: at(25),
              options: [
                {
                  id: 'allow',
                  label: '承認して実行',
                  description: null,
                  recommended: true,
                  intent: 'allow'
                },
                {
                  id: 'reject',
                  label: '差し戻す',
                  description: null,
                  recommended: false,
                  intent: 'deny'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      bot: bot('research', 'Research', '#1f7aec', 60 * 9, '比較表をまとめました'),
      chats: [
        {
          thread: home('research', 60 * 9, '比較表をまとめました'),
          replying: false,
          messages: [
            text('s1', 'user', 'ホスティング 3 社の月額を比較して。', 60 * 9 + 5),
            text('s2', 'assistant', '比較表をまとめました。タップすると全画面で開けます。', 60 * 9),
            {
              kind: 'visual',
              id: 's2v',
              file: 'hosting-cost.html',
              title: 'ホスティング月額比較',
              at: at(60 * 9)
            }
          ]
        }
      ]
    },
    {
      bot: bot('ops', 'Ops Watch', '#0d9488', 1, '実行中: ログの分類と日次要約を生成…', {
        working: true
      }),
      chats: [
        {
          thread: { ...home('ops', 1, '実行中: ログの分類と日次要約を生成…'), live: 'replying' },
          replying: true,
          messages: [
            text(
              'o1',
              'assistant',
              '最新ログを整理して日次要約を作成しています。完了したら通知します。',
              1
            )
          ]
        }
      ]
    },
    {
      bot: bot('notes', 'Meeting Notes', '#7c3aed', 60 * 30, '議事録の要点を 5 行にまとめました'),
      chats: [
        {
          thread: home('notes', 60 * 30, '議事録の要点を 5 行にまとめました'),
          replying: false,
          messages: [text('n1', 'assistant', '議事録の要点を 5 行にまとめました。', 60 * 30)]
        }
      ]
    },
    {
      bot: bot('budget', 'Budget Helper', '#059669', 60 * 50, '今月の固定費を更新しました'),
      chats: [
        {
          thread: home('budget', 60 * 50, '今月の固定費を更新しました'),
          replying: false,
          messages: [
            text('b1', 'assistant', '今月の固定費と支払いペースの試算を更新しました。', 60 * 50)
          ]
        }
      ]
    },
    {
      bot: bot('writer', 'Writer', '#e11d48', 60 * 75, '下書きを 1 本準備中です'),
      chats: [
        {
          thread: home('writer', 60 * 75, '下書きを 1 本準備中です'),
          replying: false,
          messages: [
            text(
              'w1',
              'assistant',
              '候補を 3 件ピックアップしました。明日の朝に下書きを作成します。',
              60 * 75
            )
          ]
        }
      ]
    }
  ]
}

export const DEMO_VISUAL = (
  title: string
) => `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:20px;color:#111;background:#fff}
h1{font-size:18px;margin:0 0 12px}.bars{display:flex;gap:14px;align-items:flex-end;height:140px;border-bottom:1px solid #ddd;padding:0 8px}
.bar{width:44px;border-radius:6px 6px 0 0}.labels{display:flex;gap:14px;padding:6px 8px;font-size:11px;color:#666}
.labels span{width:44px;text-align:center}table{margin-top:16px;border-collapse:collapse;font-size:13px;width:100%}
td,th{border-bottom:1px solid #eee;padding:6px 4px;text-align:left}</style></head><body>
<h1>${title}</h1><div class="bars"><div class="bar" style="height:40%;background:#d4d4d0"></div>
<div class="bar" style="height:70%;background:#18181b"></div><div class="bar" style="height:90%;background:#1f7aec"></div>
<div class="bar" style="height:55%;background:#e86f1c"></div></div><div class="labels"><span>A</span><span>B</span><span>C</span><span>D</span></div>
<table><tr><th>項目</th><th>状態</th></tr><tr><td>テスト</td><td>完了</td></tr><tr><td>文面</td><td>確認待ち</td></tr></table>
</body></html>`
