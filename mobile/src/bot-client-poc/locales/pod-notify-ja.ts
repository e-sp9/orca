export const notifyJa = {
  section: '通知',
  enabled: '通知を受け取る',
  replies: '返信の完了',
  questions: '確認と質問',
  awayOnly: 'Mac を使っている間は通知しない',
  openSettings: '端末の通知設定を開く',
  settingsFailure: '端末の設定を開けませんでした',
  retryLoad: '通知の設定を読み込めませんでした。もう一度試す',
  retrySave: '通知の設定を保存できませんでした。もう一度試す',
  revoked: '端末の設定で Sabo の通知を許可してください。',
  denied: '端末の設定で通知を許可してから、もう一度オンにしてください。',
  delivery:
    'Sabo を開いている間と、閉じた直後に届きます。届かなかった通知は、Sabo に戻ったときに最大3件まで表示します。',
  missingHost: '接続先が見つからないため、一覧を開きました',
  missingBot: 'Bot が見つからないため、一覧を開きました',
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
