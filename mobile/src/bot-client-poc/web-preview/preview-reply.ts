const markdown = [
  '## 朝の散歩を続けるコツ',
  'まずは家の近くで、無理なく歩ける道を選びましょう。朝の予定に合わせて距離を変えると続けやすくなります。',
  '### 前の晩に準備するもの',
  '- 玄関に歩きやすい靴を出しておく\n- 水筒に水を入れて冷蔵庫に置く\n- 雨の日は室内でできる運動を選ぶ',
  '### 記録の例',
  '歩いた時間と、その日の気分を一緒に残してみてください。',
  '```json\n{\n  "minutes": 15,\n  "route": "川沿い",\n  "mood": "すっきり"\n}\n```',
  '| 曜日 | 目安 |\n| --- | --- |\n| 月・水 | 10分 |\n| 土 | 20分 |',
  '地図で[近くの公園](https://www.openstreetmap.org/)を探して、週末だけ少し遠くまで歩くのもおすすめです。'
].join('\n\n')

/** A reply as bots write them, to hear what reading aloud makes of it: a heading, bold, a link, a
 *  path, a commit, a code block and a bare URL. */
const spoken = [
  '## 修正の報告',
  '**ログイン画面**の不具合を直しました。詳しくは[修正の説明](https://github.com/e-sp9/orca/pull/25)を見てください。',
  '- `mobile/src/bot-client-poc/ui/PodChatPane.tsx` を更新しました\n- コミット 03b0e3594149 を作りました',
  '```ts\nconst retryLimit = 3\n```',
  '確認用のログは https://example.com/logs/2026/12/21 にあります。明日の朝、もう一度実機で動きを確かめます。'
].join('\n\n')

export function previewReply(mode: string | null) {
  if (mode === 'speech') {
    return [spoken.slice(0, 40), spoken.slice(0, 160), spoken]
  }
  if (mode === 'short') {
    return ['明日の朝は、まず10分だけ歩いてみましょう。']
  }
  if (mode === 'long') {
    return [markdown]
  }
  if (mode === 'chunks') {
    return [19, 68, 115, 188, 221, markdown.length].map((end) => markdown.slice(0, end))
  }
  return undefined
}
