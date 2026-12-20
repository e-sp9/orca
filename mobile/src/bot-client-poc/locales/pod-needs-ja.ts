const elsewhere = 'タブにない Needs you'

export const needsJa = {
  elsewhere,
  history: (count: number) => `${elsewhere}（${count} 件）`,
  announce: (label: string, count: number, preview: string, action: string) => {
    const trimmed = preview.trim()
    if (!trimmed) {
      return `${label} ${count} 件。${action}`
    }
    return `${label} ${count} 件。${trimmed}${/[。！？.!?]$/.test(trimmed) ? '' : '。'}${action}`
  },
  openNamedChat: (name: string) => `${name}を開く`,
  readFailed: '項目を取得できませんでした',
  explanation: '削除・非表示にしたチャットなどの未回答です',
  fold: 'たたむ',
  unfold: '開く',
  check: '確認',
  openChat: 'チャットを開く',
  homeHint: '回答は Home に届きます',
  sent: '回答を送りました',
  sentHome: '回答を送りました。続きは Home に届きます',
  openHome: 'Home を開く',
  done: 'タブにない Needs you はすべて回答しました',
  where: {
    deleted: '削除したチャット',
    hidden: '非表示のチャット',
    ended: '終了したチャット',
    terminal: 'ターミナル実行',
    'off-tab': '開いているチャット',
    unlisted: '一覧にないチャット'
  }
}
