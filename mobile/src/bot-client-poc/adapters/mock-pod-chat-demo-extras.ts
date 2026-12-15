import { cardJa } from '../locales/pod-bot-card-ja'
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import { podShownPreview } from '../core/pod-transcript-noise'
import { demoJa } from '../locales/pod-demo-ja'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { demoProposalAsk, demoComparison } from './mock-pod-chat-demo-proposals'
// The demo host's documents and Bot item asks (its pictures: mock-pod-chat-demo-images). Generic on
// purpose.
import type { PodItemAskMessage } from '../core/pod-chat-model'
import { podItemAskMessage } from '../core/pod-item-ask'
import { dressDemoBot } from './mock-pod-chat-demo-avatars'
import { demoCardsBot } from './mock-pod-chat-demo-cards'
import { demoBots, type MockBot } from './mock-pod-chat-demo-data'
import { demoNoiseBot } from './mock-pod-chat-demo-noise'
import { demoReportBot } from './mock-pod-chat-demo-report'
import { addDemoWorkers } from './mock-pod-chat-demo-workers'

/** Each demo bot's items waiting on the owner, by bot id. */
export function demoItemAsks(now: number): Record<string, PodItemAskMessage[]> {
  return {
    research: [demoProposalAsk(now)],
    release: [
      podItemAskMessage(
        {
          uid: 'demo-item-12',
          number: 12,
          title: demoJa.migration,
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
                    label: demoJa.tonight,
                    detail: '利用者が少ない時間帯。所要 15 分',
                    recommended: true
                  },
                  { label: demoJa.morning, detail: '監視担当が揃う時間帯', recommended: false },
                  { label: demoJa.postpone, recommended: false }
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
  'demo-item-18': 'research:home',
  'demo-item-12': 'release:home'
}

export const demoReadVisual: PodChatFacade['readVisual'] = async (_chatId, file, _signal, source) =>
  source || file === 'plans.html'
    ? demoComparison(source)
    : { kind: 'ready', hasLocalImages: false, html: DEMO_VISUAL(file.replace(/\.html$/, '')) }

const DEMO_VISUAL = (title: string) => `<!doctype html><html lang="ja"><head><meta charset="utf-8">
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
          title: demoJa.home,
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

/** Every bot of the demo host, each with its desktop avatar. */
export function demoHostBots(now: number, alerts = false): MockBot[] {
  const bots = [
    ...demoBots(now),
    demoCardsBot(now),
    demoReportBot(now),
    demoNoiseBot(now),
    demoLongNameBot(now)
  ]
  bots.forEach(({ bot }) => dressDemoBot(bot))
  addDemoWorkers(bots, now, alerts)
  return bots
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

export const demoBotCards: PodChatFacade['botCards'] = {
  async webhook(botId, hookId, copy) {
    if (botId !== 'research' || hookId !== 'wh_DemoCardOnly0001') {
      return { status: 'gone' }
    }
    if (!copy) {
      return { status: 'ready', name: cardJa.demoName }
    }
    return {
      status:
        copy.wanted() && (await copy.write('https://example.invalid/webhook/demo-only'))
          ? 'copied'
          : 'clipboard'
    }
  },
  async create() {
    throw new Error('Demo only')
  }
}

export function mockPreview(text: string | null): string | null {
  return podShownPreview(text ? botChatPreviewText(text) : null)
}
