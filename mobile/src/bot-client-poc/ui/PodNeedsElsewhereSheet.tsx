import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { podElsewhereOrigin, type PodElsewhereEntry } from '../core/pod-needs-elsewhere'
import type { PodThreadShelf } from '../core/pod-thread-shelves'
import { listJa } from '../locales/pod-list-ja'
import { needsJa } from '../locales/pod-needs-ja'
import { threadsJa } from '../locales/pod-threads-ja'
import { PodMediaContext } from './PodMediaCards'
import { PodMessageView, type PodMessageHandlers } from './PodMessageViews'
import { PodNeedsHeader } from './PodNeedsRow'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import type { PodChatSheet } from './PodChatSheets'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { usePodImageLoader } from './use-pod-chat-sheet'
import type { PodElsewhereData } from './use-pod-needs-elsewhere'

function keyOf(entry: PodElsewhereEntry) {
  return entry.kind === 'item' ? entry.row.itemUid : `chat:${entry.thread.itemsChatId}`
}

export function PodNeedsElsewhereSheet(props: {
  footer: React.ReactNode
  data: PodElsewhereData
  bot: PodBot
  facade: PodChatFacade
  itemUid?: string
  onSheet: (sheet: PodChatSheet | null) => void
  onPickThread: (botId: string, thread: PodThread, shelf: PodThreadShelf) => void
  origin: PodFocusTarget
  topInset: number
  bottomInset: number
}) {
  const { data, bot, onSheet, origin, topInset, bottomInset } = props
  const { entries, answers, read } = data
  const theme = usePodTheme()
  const [choice, setChoice] = useState({ key: props.itemUid, index: 0 })
  const found = entries.findIndex((e) => keyOf(e) === choice.key)
  const index = found === -1 ? Math.max(0, Math.min(entries.length - 1, choice.index)) : found
  const entry = entries[index]
  const thread = entry?.thread
  const item = entry?.kind === 'item' ? entry.row : null
  const message = item && read?.messages.find((m) => m.itemUid === item.itemUid)
  const workspaceId = bot.workspaceId ?? null
  const chatId = thread?.chatId ?? item?.chat.id ?? null
  const loadImage = usePodImageLoader(props.facade, workspaceId, chatId)
  const handlers = useMemo<PodMessageHandlers>(() => {
    const back = { kind: 'needs-elsewhere', botId: bot.id, itemUid: item?.itemUid } as const
    return {
      answers,
      showContextInitially: true,
      onAnswer: data.answer,
      loadImage,
      onOpenImage: (image) => onSheet({ kind: 'image', ...image, back }),
      onOpenVisual: (visual) =>
        chatId &&
        onSheet({ kind: 'visual', workspaceId, chatId, visual, request: 1, read: null, back })
    }
  }, [answers, bot.id, chatId, data.answer, item?.itemUid, loadImage, onSheet, workspaceId])
  const local = message && answers.get(message.id)
  return (
    <PodSheet
      key={entry ? keyOf(entry) : undefined}
      testID="pod-sheet-needs-elsewhere"
      title={needsJa.elsewhere}
      subtitle={needsJa.explanation}
      onClose={() => onSheet(null)}
      {...{ origin, topInset, bottomInset }}
      footer={props.footer}
      toolbar={
        <PodNeedsHeader
          count={entries.length}
          index={index}
          onPick={(i) => setChoice({ key: keyOf(entries[i]), index: i })}
        />
      }
    >
      {entry ? (
        <View style={{ gap: 6, padding: 12 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: theme.ink }}>
            {podElsewhereOrigin(entry)}
          </Text>
          {entry.kind === 'item' && entry.landsInHome ? (
            <Text style={{ fontSize: 13, color: theme.ink2 }}>{needsJa.homeHint}</Text>
          ) : null}
          {thread ? (
            <Pressable
              testID="pod-elsewhere-open-chat"
              accessibilityRole="button"
              accessibilityLabel={needsJa.openNamedChat(thread.title)}
              style={{ minHeight: Math.max(48, POD_MIN_TAP_TARGET), justifyContent: 'center' }}
              onPress={() =>
                props.onPickThread(
                  bot.id,
                  thread,
                  entry.where === 'hidden' ? 'hidden' : entry.where === 'ended' ? 'past' : 'open'
                )
              }
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: theme.accent }}>
                {needsJa.openChat}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {message ? (
        <View style={{ backgroundColor: theme.accentSoft, borderRadius: 14, paddingVertical: 10 }}>
          <PodMediaContext.Provider value={handlers}>
            <PodMessageView
              key={message.id}
              message={
                local?.phase === 'submitting' || local?.phase === 'confirmed'
                  ? local.shown
                  : message
              }
              handlers={handlers}
            />
          </PodMediaContext.Provider>
        </View>
      ) : null}
      {!entry || (item && !message) ? (
        data.failed || read ? (
          <PodSheetRow label={listJa.reload} detail={needsJa.readFailed} onPress={data.reload} />
        ) : (
          <Text style={{ color: theme.ink2, padding: 12 }}>{threadsJa.loading}</Text>
        )
      ) : null}
    </PodSheet>
  )
}
