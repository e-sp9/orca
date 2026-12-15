import type { PodHealthResult } from '../core/pod-health-model'

export const healthJa = {
  section: 'ヘルスコネクト',
  enabled: '体重と体脂肪率を自動で送る',
  off: '指定した送信先に、オンにした日の記録から送ります。',
  offSaved: '自動送信はオフです。送信先の URL は端末に残っています。',
  host: (name: string) => `送信先、ホスト名 ${name}`,
  destination: '送信先',
  missing: '未設定',
  field: 'Webhook URL',
  paste: '貼り付け',
  save: '保存',
  clear: '送信先を削除',
  confirmClear: '送信先を削除する',
  cancel: 'キャンセル',
  foreground: 'この端末では、Sabo を開いたときだけ自動で同期します。',
  waitingForeground:
    '書き込み直後の記録があります。少し待ってから Sabo を開き直すか、「今すぐ同期」を押してください。',
  background: 'バックグラウンドの読み取りを許可',
  settings: 'ヘルスコネクトの設定を開く',
  install: 'ヘルスコネクトをインストール',
  sync: '今すぐ同期',
  test: 'テスト送信',
  latest: 'テスト送信では過去30日間の最新の1件を送ります。送信済みの記録も対象です。',
  weightOnly: '体脂肪率の読み取りが許可されていないため、体重だけを送ります。',
  invalid: 'Webhook URL を確認してください。',
  secure: 'https:// で始まる URL を入力してください。',
  failed: '操作できませんでした。もう一度お試しください。',
  sent: (time: string, count: number) => `${time} に${count}件を送信しました。`,
  withSentTime: (note: string, time: string) => `${note} 最後の送信：${time}`,
  results: {
    reset:
      '送信先を読み取れなかったため、自動送信をオフにしました。オンにして URL を保存し直してください。',
    nothing_new: '新しい記録はありません。',
    waiting: '書き込み直後の記録があります。約2分後に同期を再試行する予定です。',
    no_url: '送信先の URL を設定してください。',
    no_permission: 'ヘルスコネクトで体重の読み取りを許可してください。',
    background_denied: 'バックグラウンドでは読み取れません。Sabo を開いたときに同期します。',
    unavailable: 'この端末ではヘルスコネクトを使えません。',
    read_failed: '記録を読み取れませんでした。',
    network: '接続できませんでした。あとでもう一度同期します。',
    server_error: '送信先でエラーが発生しました。あとでもう一度同期します。',
    rejected: '送信先に拒否されました。URL を確認して保存し直してください。',
    failed: '自動送信を一時停止しました。送信先の URL を確認して保存し直してください。',
    no_record: '過去30日間に送信できる記録がありません。'
  } satisfies Record<Exclude<PodHealthResult, 'sent'>, string>
}
