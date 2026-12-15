export const notifyJa = {
  section: '通知',
  enabled: '通知を受け取る',
  replies: '返信の完了',
  questions: '確認と質問',
  awayOnly: 'Mac を使っている間は通知しない',
  openSettings: '端末の通知設定を開く',
  settingsFailure: '端末の設定を開けませんでした',
  retry: '設定を反映できませんでした。再試行',
  denied: '端末の設定で通知を許可してから、もう一度オンにしてください。',
  delivery: 'Sabo を開いている間と閉じた直後に届きます。戻ったときに未読分を最大3件受け取ります。',
  missingChat: 'チャットが見つからないため、Home を開きました',
  readFailure: 'チャットを読み込めなかったため、Home を開きました',
  demo: {
    section: '通知のデモ',
    reply: '別チャットの返信',
    item: 'Bot の質問',
    dismiss: '質問を取り消す',
    current: '表示中の返信',
    catchup: '再接続して5件を取得',
    question: 'Release Manager からの質問',
    migration: '本番の移行はいつ実行しますか？',
    viewing: '表示中のチャット',
    missed: (index: number) => `未読の返信 ${index}`,
    updated: '公開ノートを更新しました'
  }
}
