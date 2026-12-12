import { mediaJa } from '../locales/pod-media-ja'
import type { PodVisualRead, PodVisualSource } from '../core/pod-chat-model'
import { podItemAskMessage } from '../core/pod-item-ask'
import { textAndVisuals } from '../core/pod-transcript-visuals'
import { DEMO_HOST_IMAGES } from './mock-pod-chat-demo-images'

const chart = '/demo/research/hosting-chart.png'

export const demoProposalAsk = (now: number) =>
  podItemAskMessage(
    {
      uid: 'demo-item-18',
      number: 18,
      title: mediaJa.proposal.subject,
      chat: { id: 'research:home' }
    },
    {
      askId: 'e58',
      askedAt: now - 60 * 60_000 * 9 - 120_000,
      shape: {
        body: '',
        decisions: [
          {
            question: 'どのプランで進めますか？',
            replies: [
              { label: mediaJa.proposal.monthly, recommended: true },
              { label: mediaJa.proposal.yearly, recommended: false }
            ]
          }
        ]
      },
      open: [0]
    },
    [{ path: chart, name: 'hosting-chart.png' }]
  )

export function demoProposals(at: number) {
  return textAndVisuals(
    { itemId: 'plans', observedAt: at },
    'assistant',
    0,
    [
      '月払いなら、まずは少額で試せます。年払いなら年間で 2 か月分お得です。',
      '',
      '月額のグラフは \x60/demo/research/hosting-chart.png\x60 です。',
      '',
      '費用の内訳は /demo/research/details.htmlを開いてください。',
      '',
      '```html',
      '<p style="padding:16px">年間の割引額は <strong id="amount"></strong> です。</p>',
      '<script>document.querySelector("#amount").textContent = "2,000 円"</script>',
      '```',
      '',
      '::orca-visual{file="plans.html" title="月払いと年払いの比較"}'
    ].join('\n')
  )
}

export function demoComparison(source?: PodVisualSource): PodVisualRead {
  if (source?.kind === 'code') {
    return { kind: 'ready', html: source.html, hasLocalImages: false }
  }
  const detail = source?.kind === 'file'
  return {
    kind: 'ready',
    hasLocalImages: true,
    html: `<!doctype html><html lang="ja"><head>
<style>
body{padding:18px}h1{font-size:1.3rem}p{color:var(--muted-foreground)}
article{padding:16px;background:var(--card);border:1px solid var(--border);border-radius:var(--radius);margin:12px 0}
b{display:block;margin:4px 0;font-size:1.25rem}small{color:var(--muted-foreground)}
i{display:block;margin-top:12px;height:8px;border-radius:var(--radius);background:var(--chart-2)}
img{display:block;width:100%;max-width:480px;border-radius:var(--radius)}
</style></head><body>
<h1>${detail ? '費用の内訳' : '契約プランの比較'}</h1>
<p>基本プランを 1 年間使う場合</p>
<article>月払い<b>12,000 円</b><small>1,000 円 × 12 か月</small><i></i></article>
<article>年払い<b>10,000 円</b><small>初月に一括で支払い</small><i style="width:83%;background:var(--chart-4)"></i></article>
<h2>参考資料</h2><p>ホスティング各社の料金</p>
<img alt="料金の比較グラフ" src="${DEMO_HOST_IMAGES[chart]}">
</body></html>`
  }
}
