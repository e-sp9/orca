import type { MockChat } from './mock-pod-chat-demo-data'
import type { PodTextMessage } from '../core/pod-chat-model'

export function demoReleaseThreads(now: number): MockChat[] {
  const at = (minutes: number) => now - minutes * 60_000
  const text = (id: string, body: string, minutes: number): PodTextMessage => ({
    kind: 'text',
    id,
    role: 'assistant',
    text: body,
    at: at(minutes),
    streaming: false
  })
  return [
    {
      thread: {
        closed: false,
        lastActiveAt: at(7),
        preview: '公開前に手順を確認してください',
        chatId: 'release:notes',
        itemsChatId: 'release:notes',
        home: false,
        title: '公開ノート',
        live: 'needs-you'
      },
      replying: false,
      messages: [
        text('rn1', '__設定の[手順](https://example.com/)__/次へ', 8),
        {
          kind: 'ask',
          id: 'rn2',
          itemId: 'rn2',
          revision: 1,
          state: 'pending',
          answered: {},
          at: at(7),
          questions: [
            {
              id: 'publish',
              question: 'この手順を公開しますか？',
              header: null,
              multiSelect: false,
              allowsFreeText: true,
              skippable: false,
              options: [
                {
                  id: 'yes',
                  label: '公開する',
                  description: null,
                  recommended: true,
                  intent: 'allow'
                }
              ]
            }
          ]
        }
      ]
    },
    ...Array.from({ length: 5 }, (_, index): MockChat => {
      const run = index + 1
      const minutes = 5 + (5 - run) * 24 * 60
      const chatId = `release:run-${run}`
      const preview =
        run === 5 ? 'チェックを実行しています' : `第 ${run} 回のチェックが完了しました`
      return {
        thread: {
          chatId,
          itemsChatId: chatId,
          title: `リリース確認 run ${run}`,
          home: false,
          live: run === 5 ? 'replying' : 'idle',
          lastActiveAt: at(minutes),
          preview,
          closed: false
        },
        replying: run === 5,
        messages: [text(`result-${run}`, preview, minutes)]
      }
    })
  ]
}
