// The workers the demo host has out, by the chat that started them, so every way PodChat shows them
// can be looked at without a desktop: Release Manager's bot is quiet while two workers (Codex and
// Claude) run in its hand-off chat, whose desktop tab has closed; Inbox Triage's Home has one at work
// after its bot went quiet; Research's Home has one waiting on the person. Generic tasks only.
import type { PodThreadWorker } from '../core/pod-chat-model'
import type { MockBot } from './mock-pod-chat-demo-data'

const MINUTE = 60_000

/** A worker as the chat tree lists it, started `minutes` ago. */
export function demoWorker(
  key: string,
  title: string,
  minutes: number,
  now: number,
  extra: Partial<PodThreadWorker> = {}
): PodThreadWorker {
  return {
    key,
    title,
    state: 'running',
    startedAt: now - minutes * MINUTE,
    dispatchId: `dispatch-${key}`,
    ...extra
  }
}

const DEMO_WORKERS: Readonly<Record<string, (now: number) => PodThreadWorker[]>> = {
  'release:handoff': (now) => [
    demoWorker(
      'release-e2e',
      'ステージングで E2E テストを実行し、失敗したケースをまとめる',
      6,
      now,
      { agent: 'codex' }
    ),
    demoWorker('release-notes', '変更履歴の文面を整えて PR の説明を下書きする', 18, now, {
      agent: 'claude'
    })
  ],
  'triage:home': (now) => [
    demoWorker(
      'triage-rules',
      '受信箱の仕分けルールを更新して、未分類のメールを振り分け直す',
      4,
      now,
      { agent: 'claude' }
    )
  ],
  'research:home': (now) => [
    demoWorker('research-pricing', '競合 3 社の料金ページを取得して差分を表にする', 52, now, {
      state: 'needs-you',
      agent: 'codex'
    })
  ]
}

/** Puts the demo's workers under their chats. */
export function addDemoWorkers(bots: readonly MockBot[], now: number, alerts = false): void {
  for (const { chats } of bots) {
    for (const chat of chats) {
      const running =
        alerts && chat.thread.itemsChatId === 'release:home'
          ? [demoWorker('release-check', '移行手順を確認中', 3, now, { agent: 'codex' })]
          : DEMO_WORKERS[chat.thread.itemsChatId]?.(now)
      if (running) {
        chat.thread = { ...chat.thread, running, runningTotal: running.length }
      }
    }
  }
}
