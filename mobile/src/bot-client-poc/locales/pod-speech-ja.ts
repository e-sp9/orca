export const speechJa = {
  // Read aloud in place of what a voice can't say.
  codeBlock: 'コードは画面で確認してください。',
  tableRest: '表の続きは画面で確認してください。',
  moreOnScreen: '続きは画面で確認してください。',
  link: 'リンク',
  code: 'コード',
  file: 'ファイル',
  // The controls.
  handsfree: 'ハンズフリー読み上げ',
  handsfreeHint: 'オンのあいだ、このチャットに届いた新しい返信を読み上げます',
  play: '返信を読み上げる',
  stopReply: '読み上げを止める',
  stop: '停止',
  retry: '再試行',
  dismiss: '閉じる',
  // The bar above the composer.
  fetching: (percent: number | null) =>
    percent === null ? '音声モデルを取得しています' : `音声モデルを取得しています ${percent}%`,
  speaking: '読み上げ中',
  waiting: '読み上げの準備中',
  failedModel: '音声モデルを取得できませんでした。通信を確認してください。',
  failedSpeech: '読み上げに失敗しました。'
} as const
