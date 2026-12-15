// The demo host's side chats, shaped as a desktop lists them: a few with their tab open, finished
// runs and mail chats whose tab closed, an ended chat, and one whose delete the host refuses while
// the two workers it handed the checks to are still at work.
import { demoJa } from '../locales/pod-demo-ja'
import type { MockChat } from './mock-pod-chat-demo-data'
import type { PodTextMessage, PodThreadDeleteRefusal } from '../core/pod-chat-model'

const MINUTE = 60_000

/** Chats the demo host won't delete, and why: an orchestration still waits on this one. */
export const DEMO_DELETE_REFUSALS: Readonly<Record<string, PodThreadDeleteRefusal>> = {
  'release:handoff': 'workers'
}

function said(id: string, body: string, at: number): PodTextMessage {
  return { kind: 'text', id, role: 'assistant', text: body, at, streaming: false }
}

/** Finished runs of an automation, newest last: each in a chat of its own whose tab has closed. */
export function demoPastRuns(
  botId: string,
  title: string,
  count: number,
  now: number,
  everyMinutes: number
): MockChat[] {
  return Array.from({ length: count }, (_, index): MockChat => {
    const run = index + 1
    const at = now - (count - index) * everyMinutes * MINUTE
    const chatId = `${botId}:run-${run}`
    const preview = `第 ${run} 回の実行が完了しました`
    return {
      thread: {
        chatId,
        itemsChatId: chatId,
        title: demoJa.run(title, run),
        home: false,
        live: 'idle',
        lastActiveAt: at,
        preview,
        closed: false,
        origin: 'automation',
        tab: false
      },
      replying: false,
      messages: [said(`${chatId}-1`, preview, at)]
    }
  })
}

export function demoReleaseThreads(now: number): MockChat[] {
  const at = (minutes: number) => now - minutes * MINUTE
  const text = (id: string, body: string, minutes: number): PodTextMessage =>
    said(id, body, at(minutes))
  return [
    {
      thread: {
        closed: false,
        lastActiveAt: at(7),
        preview: '公開前に手順を確認してください',
        chatId: 'release:notes',
        itemsChatId: 'release:notes',
        home: false,
        title: demoJa.notes,
        live: 'needs-you',
        origin: 'side',
        tab: true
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
                  label: demoJa.publish,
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
      const preview = `第 ${run} 回のチェックが完了しました`
      return {
        thread: {
          chatId,
          itemsChatId: chatId,
          title: demoJa.releaseRun(run),
          home: false,
          live: 'idle',
          lastActiveAt: at(minutes),
          preview,
          closed: false,
          origin: 'automation',
          tab: false
        },
        replying: false,
        messages: [text(`result-${run}`, preview, minutes)]
      }
    }),
    {
      // The bot's turn is over and its desktop tab closed, but the two workers it started are still
      // at work: the chat stays open, and the host refuses its delete until they settle.
      thread: {
        chatId: 'release:handoff',
        itemsChatId: 'release:handoff',
        title: demoJa.handoff,
        home: false,
        live: 'idle',
        lastActiveAt: at(18),
        preview: '検証ワーカーの完了を待っています',
        closed: false,
        origin: 'side',
        tab: false
      },
      replying: false,
      messages: [
        text(
          'handoff-1',
          'E2E テストと変更履歴の下書きを、それぞれワーカーに任せました。終わりしだいここで報告します。',
          18
        ),
        text('handoff-2', '検証ワーカーの完了を待っています', 18)
      ]
    },
    {
      thread: {
        chatId: 'release:legacy',
        itemsChatId: 'release:legacy',
        title: demoJa.oldRelease,
        home: false,
        live: 'idle',
        lastActiveAt: at(60 * 24 * 9),
        preview: '新しい手順に移行しました',
        closed: true,
        closedAt: at(60 * 24 * 9),
        origin: 'side',
        tab: false
      },
      replying: false,
      messages: [text('legacy-1', '新しい手順に移行しました', 60 * 24 * 9)]
    }
  ]
}

/** Inbox Triage's side chats besides its mail chat: one with its tab open, and its finished runs. */
export function demoTriageThreads(now: number): MockChat[] {
  const at = now - 20 * MINUTE
  return [
    {
      thread: {
        chatId: 'triage:followup',
        itemsChatId: 'triage:followup',
        title: demoJa.followUp,
        home: false,
        live: 'idle',
        lastActiveAt: at,
        preview: '返信待ちを 4 件に絞りました',
        closed: false,
        origin: 'side',
        tab: true
      },
      replying: false,
      messages: [
        said('followup-1', '返信待ちを 4 件に絞りました。期限の近い順に並べています。', at)
      ]
    },
    ...demoPastRuns('triage', '受信箱の仕分け', 12, now, 60 * 6)
  ]
}

/** A chat the phone starts: no desktop tab, so the phone keeps it open as a tab of its own. */
export function demoNewThread(chatId: string, at: number): MockChat {
  return {
    thread: {
      chatId,
      itemsChatId: chatId,
      title: demoJa.newChat,
      home: false,
      live: 'idle',
      lastActiveAt: at,
      preview: null,
      closed: false,
      origin: 'side',
      tab: false
    },
    replying: false,
    messages: []
  }
}

export function demoElsewhereThreads(now: number): MockChat[] {
  return ['release:hotfix', 'release:home-old'].map((id, index) => {
    const chat = demoNewThread(id, now - (index + 1) * MINUTE)
    chat.thread.title = index ? '以前の Home' : '修正版'
    chat.thread.closed = index === 1
    chat.thread.tab = index === 0
    return chat
  })
}
