export const mediaJa = {
  waitingCount: (count: number) => `要確認 ${count}`,
  jumpToWaiting: (count: number) => `上にある要確認 ${count} 件へ移動`,
  latestReply: '最新の返信',
  waitingForAnswer: '回答待ち',
  documentName: 'HTML 資料',
  preview: 'プレビュー',
  open: (name: string) => `${name} を開く`,
  htmlCaption: (name?: string) => `HTML · ${name ?? 'タップで開く'}`,
  retryImage: (name: string) => `${name} を再読み込み`,
  enlargeImage: (name: string) => `${name} を拡大`,
  retry: 'もう一度読み込む',
  loading: '資料を読み込み中…',
  imageFailed: '画像を表示できませんでした。',
  documentFailed: '資料を表示できませんでした。',
  readFailure: {
    'too-large': '資料が 512 KB を超えています。ファイルを小さくしてください。',
    'no-workspace': 'ワークスペースのない Bot ではこのファイルを開けません。',
    attachment:
      '添付ファイルを開けません。削除や変更がないか、ホストが添付の読み込みに対応しているか確認してください。',
    session:
      'このチャットで資料を開けません。別のセッションで作成した資料は、元のチャットで開いてください。',
    refused: '資料を開けません。ホストにファイルがあるか確認してください。',
    unreachable: '資料を読み込めません。ホストとの接続を確認してください。'
  },
  imageFailure: {
    not_found: '画像が見つかりません',
    not_an_image: '画像形式を確認してください',
    too_large: '画像が大きすぎます',
    unavailable: '画像を読み込めません'
  },
  proposal: {
    subject: 'ホスティングの契約',
    monthly: '月払いで試す',
    yearly: '年払いで契約する'
  }
}
