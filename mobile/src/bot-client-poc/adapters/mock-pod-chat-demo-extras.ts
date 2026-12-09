// The demo host's documents, host-side images and Bot item asks. Generic on purpose.
import type { PodItemAskMessage } from '../core/pod-chat-model'
import { podItemAskMessage } from '../core/pod-item-ask'
import { demoCardsBot } from './mock-pod-chat-demo-cards'
import { demoBots, type MockBot } from './mock-pod-chat-demo-data'
import { demoReportBot } from './mock-pod-chat-demo-report'

// Base64 (ASCII-only drawings), which every Image implementation decodes.
function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${btoa(svg)}`
}

/** Images the demo host can read, by host path; any other path reads as missing. */
export const DEMO_HOST_IMAGES: Readonly<Record<string, string>> = {
  '/demo/research/hosting-chart.png': svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
<rect width="320" height="200" fill="#f6f6f4"/><text x="16" y="28" font-family="sans-serif" font-size="13" fill="#444">Monthly cost (3 hosts)</text>
<rect x="40" y="110" width="52" height="66" rx="6" fill="#d4d4d0"/><rect x="134" y="70" width="52" height="106" rx="6" fill="#18181b"/>
<rect x="228" y="48" width="52" height="128" rx="6" fill="#1f7aec"/><line x1="24" y1="177" x2="296" y2="177" stroke="#dededb"/></svg>`
  ),
  '/demo/items/staging-diff.png': svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
<rect width="320" height="180" fill="#18181b"/><rect x="14" y="14" width="292" height="24" rx="6" fill="#27272a"/>
<text x="24" y="31" font-family="monospace" font-size="11" fill="#a1a1aa">migrate --dry-run staging</text>
<rect x="14" y="50" width="292" height="22" rx="4" fill="#14532d"/><text x="24" y="65" font-family="monospace" font-size="11" fill="#86efac">+ users.last_seen_at (index)</text>
<rect x="14" y="78" width="292" height="22" rx="4" fill="#14532d"/><text x="24" y="93" font-family="monospace" font-size="11" fill="#86efac">+ orders.archived (default false)</text>
<text x="24" y="130" font-family="monospace" font-size="11" fill="#e4e4e7">rehearsal: 14m 52s - 0 errors</text></svg>`
  )
}

/** Each demo bot's items waiting on the owner, by bot id. */
export function demoItemAsks(now: number): Record<string, PodItemAskMessage[]> {
  return {
    release: [
      podItemAskMessage(
        {
          uid: 'demo-item-12',
          number: 12,
          title: 'ステージング DB の移行タイミング',
          chat: { id: 'release:home' }
        },
        {
          askId: 'e41',
          askedAt: now - 3 * 60_000,
          shape: {
            body: 'ステージングで**移行リハーサル**が完了しました（差分のスクショを添付）。手順は [移行手順書](item:9) と `migrate --dry-run` の出力を参照してください。',
            decisions: [
              {
                question: '本番の移行はいつ実行しますか？',
                replies: [
                  {
                    label: '今夜 22 時に実行',
                    detail: '利用者が少ない時間帯。所要 15 分',
                    recommended: true
                  },
                  { label: '明朝 7 時に実行', detail: '監視担当が揃う時間帯', recommended: false },
                  { label: '来週まで延期', recommended: false }
                ]
              }
            ]
          },
          open: [0]
        },
        [{ path: '/demo/items/staging-diff.png', name: 'staging-diff.png' }]
      )
    ]
  }
}

/** Which demo chat each demo item sits in. */
export const DEMO_ITEM_CHATS: Readonly<Record<string, string>> = {
  'demo-item-12': 'release:home'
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
<h1>${title}</h1><a href="#totals">集計表へ移動</a><div class="bars"><div class="bar" style="height:40%;background:#d4d4d0"></div>
<div class="bar" style="height:70%;background:#18181b"></div><div class="bar" style="height:90%;background:#1f7aec"></div>
<div class="bar" style="height:55%;background:#e86f1c"></div></div><div class="labels"><span>A</span><span>B</span><span>C</span><span>D</span></div>
<table id="totals"><tr><th>項目</th><th>状態</th></tr><tr><td>テスト</td><td>完了</td></tr><tr><td>文面</td><td>確認待ち</td></tr></table>
</body></html>`

/** A bot with a very long name and preview: rows, the pill and the composer must truncate, not overflow. */
export function demoLongNameBot(now: number): MockBot {
  const at = now - 60 * 60_000
  const said =
    '来期のクラウド契約について、3 社の見積もりと過去 12 か月の利用実績を突き合わせた比較表を作成しました。'
  return {
    bot: {
      id: 'vendor',
      name: 'Quarterly Infrastructure Cost Review and Vendor Negotiation Assistant',
      homeChatId: 'vendor:home',
      needsYou: 0,
      working: false,
      paused: false,
      preview: said,
      lastActiveAt: at,
      // A black glyph: it flips to ink in Dark, and its chat takes the neutral theme tone.
      avatarColor: '#141414',
      workspaceId: 'ws-vendor',
      createdAt: null
    },
    chats: [
      {
        thread: {
          chatId: 'vendor:home',
          itemsChatId: 'vendor:home',
          title: 'Home',
          home: true,
          live: 'idle',
          lastActiveAt: at,
          preview: said,
          closed: false
        },
        replying: false,
        messages: [
          {
            kind: 'text',
            id: 'v1',
            role: 'assistant',
            text: `${said}長期契約の割引条件（https://example.com/very/long/path/to/the/pricing/terms/2027/annual-commitment）も含めています。`,
            at,
            streaming: false
          }
        ]
      }
    ]
  }
}

/** Every bot of the demo host. */
export function demoHostBots(now: number): MockBot[] {
  return [...demoBots(now), demoCardsBot(now), demoReportBot(now), demoLongNameBot(now)]
}

export function demoNeedsYouByChat(
  bot: MockBot,
  items: readonly PodItemAskMessage[]
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { thread, messages } of bot.chats) {
    const prompts = messages.filter(
      (message) =>
        (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
    )
    counts.set(thread.itemsChatId, prompts.length)
  }
  for (const item of items) {
    if (item.state === 'pending' && item.chatId) {
      counts.set(item.chatId, (counts.get(item.chatId) ?? 0) + 1)
    }
  }
  return counts
}
