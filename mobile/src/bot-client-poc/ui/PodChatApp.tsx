// PodChat's root. It knows only the facade, so the same screens run against a paired desktop
// (rpc-pod-chat) or the in-memory demo (mock-pod-chat). Narrow screens show one pane at a time;
// from POD_TWO_PANE_MIN_WIDTH (an unfolded Fold) the list and the chat sit side by side.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodImageDraft,
  PodPromptMessage,
  PodPromptPick,
  PodVisualMessage,
  PodVisualRead
} from '../core/pod-chat-model'
import { podPinnedBots, togglePodPin, type PodListFilter } from '../core/pod-bot-list'
import { podPromptAnsweredLocally } from '../core/pod-ask-answer'
import { PodChatPane } from './PodChatPane'
import { PodPairingWelcome } from './PodPairingWelcome'
import { PodChatSheets, type PodChatSheet } from './PodChatSheets'
import { PodTalkList } from './PodTalkList'
import {
  POD_LIST_PANE_WIDTH,
  POD_TWO_PANE_MIN_WIDTH,
  PodThemeContext,
  podTheme,
  usePodTheme,
  type PodThemeMode
} from './pod-theme'
import { usePodBots, usePodHost, usePodThreads, usePodTranscript } from './use-pod-chat-data'

export type PodChatAppProps = {
  /** Null until a desktop is paired: the welcome screen shows instead. */
  facade: PodChatFacade | null
  onPairScan: () => void
  onPairPaste: () => void
  /** Picks screenshots or photos; absent where the platform has no picker wired. */
  pickImages?: () => Promise<PodImageDraft[]>
  initialThemeMode?: PodThemeMode
  initialBotId?: string
  initialView?: 'list' | 'chat'
  insets?: { top: number; bottom: number }
  /** Pinned bot ids to start with (a store would persist these). */
  initialPinnedIds?: readonly string[]
}

export function PodChatApp(props: PodChatAppProps) {
  const [mode, setMode] = useState<PodThemeMode>(props.initialThemeMode ?? 'light')
  const theme = podTheme(mode)
  const insets = props.insets ?? { top: 0, bottom: 0 }
  return (
    <PodThemeContext.Provider value={theme}>
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        {props.facade ? (
          <PodChatShell
            {...props}
            facade={props.facade}
            insets={insets}
            mode={mode}
            onMode={setMode}
          />
        ) : (
          <PodPairingWelcome
            onScan={props.onPairScan}
            onPaste={props.onPairPaste}
            topInset={insets.top}
          />
        )}
      </View>
    </PodThemeContext.Provider>
  )
}

type Sheet = PodChatSheet

type Draft = { text: string; images: PodImageDraft[] }
const EMPTY_DRAFT: Draft = { text: '', images: [] }

function PodChatShell(
  props: PodChatAppProps & {
    facade: PodChatFacade
    insets: { top: number; bottom: number }
    mode: PodThemeMode
    onMode: (mode: PodThemeMode) => void
  }
) {
  const { facade } = props
  const theme = usePodTheme()
  const { width } = useWindowDimensions()
  const wide = width >= POD_TWO_PANE_MIN_WIDTH
  const host = usePodHost(facade)
  const { bots, loading, error, reload: reloadBots } = usePodBots(facade)
  const [pinnedIds, setPinnedIds] = useState<readonly string[]>(props.initialPinnedIds ?? [])
  const pinned = useMemo(() => podPinnedBots(bots, pinnedIds), [bots, pinnedIds])
  const [selectedBotId, setSelectedBotId] = useState<string | null>(props.initialBotId ?? null)
  const [chatChoice, setChatChoice] = useState<{ botId: string; chatId: string } | null>(null)
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(props.initialView ?? 'list')
  const [filter, setFilter] = useState<PodListFilter>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [sending, setSending] = useState(false)
  const [answered, setAnswered] = useState<ReadonlyMap<string, PodPromptMessage>>(new Map())
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) {
      clearTimeout(toastTimer.current)
    }
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(tick)
  }, [])

  // On a wide screen the chat pane is always showing, so open the first pinned bot.
  useEffect(() => {
    if (wide && !selectedBotId && pinned[0]) {
      setSelectedBotId(pinned[0].id)
    }
  }, [wide, selectedBotId, pinned])

  const bot = bots.find((each) => each.id === selectedBotId) ?? null
  const { threads, reload: reloadThreads } = usePodThreads(facade, selectedBotId)
  const homeThread = threads.find((thread) => thread.home) ?? null
  const chatId =
    (chatChoice && chatChoice.botId === selectedBotId ? chatChoice.chatId : null) ??
    homeThread?.chatId ??
    bot?.homeChatId ??
    null
  const thread = threads.find((each) => each.chatId === chatId) ?? null
  const { transcript, error: transcriptError } = usePodTranscript(facade, chatId)

  // A card answered here reads as answered until the host's echo agrees.
  const shownTranscript = useMemo(() => {
    if (!transcript || answered.size === 0) {
      return transcript
    }
    return {
      ...transcript,
      messages: transcript.messages.map((message) =>
        (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
          ? (answered.get(message.id) ?? message)
          : message
      )
    }
  }, [transcript, answered])

  // Counts and previews follow what the open chat shows.
  const pendingInChat =
    transcript?.messages.filter(
      (message) =>
        (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
    ).length ?? 0
  const lastId = transcript?.messages.at(-1)?.id
  const replying = transcript?.replying
  useEffect(() => {
    const later = setTimeout(reloadBots, 400)
    return () => clearTimeout(later)
  }, [pendingInChat, lastId, replying, reloadBots])

  const draft = (chatId && drafts[chatId]) || EMPTY_DRAFT
  const setDraft = (next: (previous: Draft) => Draft) => {
    if (chatId) {
      setDrafts((previous) => ({ ...previous, [chatId]: next(previous[chatId] ?? EMPTY_DRAFT) }))
    }
  }

  const selectBot = (botId: string) => {
    setSelectedBotId(botId)
    setChatChoice(null)
    setMobileView('chat')
  }

  const newThread = async () => {
    const target = bot ?? pinned[0] ?? null
    if (!target) {
      showToast('Bot を選んでください')
      return
    }
    try {
      const created = await facade.startThread(target.id)
      setSelectedBotId(target.id)
      setChatChoice({ botId: target.id, chatId: created })
      setMobileView('chat')
      setSheet(null)
      reloadThreads()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '新しいチャットを作れませんでした')
    }
  }

  const send = async () => {
    if (!chatId || sending) {
      return
    }
    const sent = draft
    setSending(true)
    setDraft(() => EMPTY_DRAFT)
    try {
      const imagePaths: string[] = []
      for (const image of sent.images) {
        imagePaths.push(await facade.uploadImage(chatId, image))
      }
      const outcome = await facade.send(chatId, { text: sent.text, imagePaths })
      if (outcome.status === 'rejected') {
        setDraft(() => sent)
        showToast(outcome.message)
      } else if (outcome.status === 'unknown') {
        showToast('送信結果を確認中です（再接続後に反映されます）')
      }
    } catch (failure) {
      setDraft(() => sent)
      showToast(failure instanceof Error ? failure.message : '送信できませんでした')
    } finally {
      setSending(false)
    }
  }

  const answer = async (prompt: PodPromptMessage, pick: PodPromptPick) => {
    if (!chatId) {
      return
    }
    setAnswered((previous) =>
      new Map(previous).set(prompt.id, podPromptAnsweredLocally(prompt, pick))
    )
    const outcome = await facade.answer(chatId, prompt, pick)
    if (outcome.status === 'rejected') {
      setAnswered((previous) => {
        const next = new Map(previous)
        next.delete(prompt.id)
        return next
      })
      showToast(outcome.message)
      return
    }
    reloadBots()
    reloadThreads()
  }

  const openVisual = (visual: PodVisualMessage) => {
    if (!chatId) {
      return
    }
    setSheet({ kind: 'visual', chatId, visual, read: null })
    void facade
      .readVisual(chatId, visual.file)
      .catch((): PodVisualRead => ({ kind: 'unavailable', reason: 'unreachable' }))
      .then((read) =>
        setSheet((current) =>
          current?.kind === 'visual' && current.visual.id === visual.id
            ? { ...current, read }
            : current
        )
      )
  }

  const attach = async () => {
    if (!props.pickImages) {
      setSheet({ kind: 'attach' })
      return
    }
    try {
      const picked = await props.pickImages()
      if (picked.length > 0) {
        setDraft((previous) => ({ ...previous, images: [...previous.images, ...picked] }))
      }
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '画像を読み込めませんでした')
    }
  }

  const list = (
    <PodTalkList
      bots={bots}
      pinned={pinned}
      selectedBotId={wide || mobileView === 'chat' ? selectedBotId : null}
      filter={filter}
      query={query}
      searchOpen={searchOpen}
      host={host}
      loading={loading}
      error={error}
      now={now}
      onSelectBot={selectBot}
      onTogglePin={(botId) => {
        setPinnedIds((previous) => togglePodPin(previous, botId))
        showToast(pinnedIds.includes(botId) ? 'ピン留めを外しました' : 'ピン留めしました')
      }}
      onFilter={setFilter}
      onQuery={setQuery}
      onToggleSearch={() => {
        setSearchOpen((open) => !open)
        setQuery('')
      }}
      onNewThread={() => void newThread()}
      onOpenHost={() => setSheet({ kind: 'host' })}
    />
  )

  const chat = (
    <PodChatPane
      bot={bot}
      thread={thread}
      transcript={shownTranscript}
      error={transcriptError}
      wide={wide}
      topInset={props.insets.top}
      bottomInset={props.insets.bottom}
      draftText={draft.text}
      draftImages={draft.images}
      sending={sending}
      onDraftText={(text) => setDraft((previous) => ({ ...previous, text }))}
      onRemoveImage={(id) =>
        setDraft((previous) => ({
          ...previous,
          images: previous.images.filter((image) => image.id !== id)
        }))
      }
      onSend={() => void send()}
      onAttach={() => void attach()}
      onMic={() => showToast('音声入力は PoC では未接続です')}
      onBack={() => setMobileView('list')}
      onOpenThreads={() => {
        reloadThreads()
        setSheet({ kind: 'threads' })
      }}
      onOpenMenu={() => setSheet({ kind: 'menu' })}
      handlers={{ onAnswer: (prompt, pick) => void answer(prompt, pick), onOpenVisual: openVisual }}
    />
  )

  return (
    <View
      style={[styles.root, { paddingTop: wide || mobileView === 'list' ? props.insets.top : 0 }]}
    >
      {wide ? (
        <View style={styles.twoPane}>
          <View style={[styles.listPane, { borderRightColor: theme.border }]}>{list}</View>
          <View style={styles.chatPane}>{chat}</View>
        </View>
      ) : mobileView === 'list' ? (
        list
      ) : (
        chat
      )}

      {sheet ? (
        <PodChatSheets
          sheet={sheet}
          bot={bot}
          botPinned={bot ? pinnedIds.includes(bot.id) : false}
          threads={threads}
          host={host}
          mode={props.mode}
          now={now}
          onClose={() => setSheet(null)}
          onPickThread={(picked) => {
            if (bot) {
              setChatChoice({ botId: bot.id, chatId: picked })
            }
            setSheet(null)
          }}
          onNewThread={() => void newThread()}
          onToggleMode={() => {
            props.onMode(props.mode === 'light' ? 'dark' : 'light')
            setSheet(null)
          }}
          onTogglePin={() => {
            if (bot) {
              setPinnedIds((previous) => togglePodPin(previous, bot.id))
            }
            setSheet(null)
          }}
          onRefresh={() => {
            reloadBots()
            reloadThreads()
            setSheet(null)
          }}
          onRepair={props.onPairScan}
        />
      ) : null}
      {toast ? (
        <View pointerEvents="none" style={[styles.toastWrap, { bottom: 92 + props.insets.bottom }]}>
          <Pressable style={[styles.toast, { backgroundColor: theme.pillButton }]}>
            <Text style={[styles.toastText, { color: theme.pillButtonText }]}>{toast}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  twoPane: { flex: 1, flexDirection: 'row' },
  listPane: { width: POD_LIST_PANE_WIDTH, borderRightWidth: 1 },
  chatPane: { flex: 1 },
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  toast: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, maxWidth: '86%' },
  toastText: { fontSize: 12.5, fontWeight: '500' }
})
