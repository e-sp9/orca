// PodChat's root. It knows only the facade, so the same screens run against a paired desktop
// (rpc-pod-chat) or the in-memory demo (mock-pod-chat). Narrow screens show one pane at a time;
// from POD_TWO_PANE_MIN_WIDTH (an unfolded Fold) the list and the chat sit side by side, and the
// chat's lead pill hides the list to give the chat the whole width. The demo is marked on screen and
// keeps its own pinned row, apart from the paired desktop's.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodImageDraft, PodVisualMessage } from '../core/pod-chat-model'
import {
  podGlyphAssignments,
  podGlyphFor,
  podSelectedBot,
  podShowsBotList,
  podPinnedBots,
  type PodListFilter
} from '../core/pod-bot-list'
import { podAnsweredHere } from '../core/pod-answer-state'
import type { PodPinnedStore } from '../core/pod-pinned-store'
import { podShownMessages } from '../core/pod-shown-messages'
import { PodChatPane } from './PodChatPane'
import { PodChatSheets } from './PodChatSheets'
import { PodPairingWelcome } from './PodPairingWelcome'
import { PodStatusBar } from './PodStatusBar'
import { PodTalkList } from './PodTalkList'
import { PodToast, usePodToast } from './PodToast'
import {
  POD_LIST_PANE_WIDTH,
  POD_TWO_PANE_MIN_WIDTH,
  PodThemeContext,
  podTheme,
  usePodTheme,
  type PodThemeMode
} from './pod-theme'
import { usePodChatActions } from './use-pod-chat-actions'
import {
  usePodBots,
  usePodConversationReload,
  usePodHost,
  usePodItemAsks,
  usePodThreads,
  usePodTranscript
} from './use-pod-chat-data'
import { usePodNeedsYou } from './use-pod-needs-you'
import { usePodChatSheet } from './use-pod-chat-sheet'
import { podAsyncPinnedStore, podDemoPinnedStore, usePodPinned } from './use-pod-pinned'

export type PodChatAppProps = {
  /** Null until a desktop is paired: the welcome screen shows instead. */
  facade: PodChatFacade | null
  onPairScan: () => void
  onPairPaste: () => void
  /** Picks screenshots or photos; absent where the platform has no picker wired. */
  pickImages?: () => Promise<PodImageDraft[]>
  /** A fixed starting theme (previews); without it PodChat follows the system's Light / Dark. */
  initialThemeMode?: PodThemeMode
  initialBotId?: string
  initialView?: 'list' | 'chat'
  insets?: { top: number; bottom: number }
  /** Pinned bot ids until the saved ones load (or when none were saved). */
  initialPinnedIds?: readonly string[]
  /** Where pins persist; AsyncStorage by default (the demo host's under a key of its own). */
  pinnedStore?: PodPinnedStore
}

export function PodChatApp(props: PodChatAppProps) {
  const system = useColorScheme()
  // The system's appearance until the menu picks one for PodChat (and again once it says so).
  const [picked, setMode] = useState<PodThemeMode | null>(props.initialThemeMode ?? null)
  const mode: PodThemeMode = picked ?? (system === 'dark' ? 'dark' : 'light')
  const theme = podTheme(mode)
  const insets = props.insets ?? { top: 0, bottom: 0 }
  return (
    <PodThemeContext.Provider value={theme}>
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        <PodStatusBar mode={mode} />
        {props.facade ? (
          <PodChatShell
            key={JSON.stringify([props.facade.source, props.facade.getHost().hostId])}
            {...props}
            facade={props.facade}
            insets={insets}
            mode={mode}
            followingSystem={picked === null}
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

function PodChatShell(
  props: PodChatAppProps & {
    facade: PodChatFacade
    insets: { top: number; bottom: number }
    mode: PodThemeMode
    followingSystem: boolean
    /** A theme picked for PodChat, or null to follow the system again. */
    onMode: (mode: PodThemeMode | null) => void
  }
) {
  const { facade } = props
  const demo = facade.source === 'mock'
  const theme = usePodTheme()
  const { width } = useWindowDimensions()
  const wide = width >= POD_TWO_PANE_MIN_WIDTH
  const host = usePodHost(facade)
  const botList = usePodBots(facade)
  const { bots, reload: reloadBots } = botList
  const store = useMemo(
    () => (demo ? podDemoPinnedStore : podAsyncPinnedStore(host.hostId)),
    [demo, host.hostId]
  )
  const { pinnedIds, toggle: togglePin } = usePodPinned(
    props.pinnedStore ?? store,
    props.initialPinnedIds
  )
  const pinned = useMemo(() => podPinnedBots(bots, pinnedIds), [bots, pinnedIds])
  const glyphs = useMemo(() => podGlyphAssignments(bots), [bots])
  const glyphOf = useCallback((bot: PodBot) => glyphs.get(bot.id) ?? podGlyphFor(bot), [glyphs])
  const [requestedBotId, setSelectedBotId] = useState<string | null>(props.initialBotId ?? null)
  const [chatChoice, setChatChoice] = useState<{ botId: string; chatId: string } | null>(null)
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(props.initialView ?? 'list')
  const [filter, setFilter] = useState<PodListFilter>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const { sheet, setSheet, openVisual } = usePodChatSheet(facade)
  const { toast, showToast } = usePodToast()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(tick)
  }, [])

  const bot = podSelectedBot(bots, requestedBotId, wide ? (pinned[0] ?? null) : null)
  const selectedBotId = bot?.id ?? null
  const showSidebar = podShowsBotList(sidebarOpen, bot)
  const showMobileList = mobileView === 'list' || !bot

  if (!botList.loading && !botList.error && requestedBotId !== selectedBotId) {
    setSelectedBotId(selectedBotId)
    setChatChoice(null)
    setMobileView('list')
  }

  const { threads, reload: reloadThreads } = usePodThreads(facade, selectedBotId)
  const homeThread = threads.find((thread) => thread.home) ?? null
  const chatId =
    (chatChoice && chatChoice.botId === selectedBotId ? chatChoice.chatId : null) ??
    homeThread?.chatId ??
    bot?.homeChatId ??
    null
  const thread = threads.find((each) => each.chatId === chatId) ?? null
  const itemsChatId = thread?.itemsChatId ?? null
  const scope = JSON.stringify([selectedBotId, chatId])
  const {
    transcript,
    read: transcriptRead,
    error: transcriptError,
    reload: reloadTranscript
  } = usePodTranscript(facade, selectedBotId, chatId)
  const {
    itemAsks,
    read: itemsRead,
    reload: reloadItems,
    retry: retryItems
  } = usePodItemAsks(facade, selectedBotId, chatId, itemsChatId)
  const { otherChats, needsElsewhere, reloadNeedsByChat } = usePodNeedsYou({
    facade,
    bot,
    bots,
    chatId,
    itemsChatId,
    connected: host.state === 'connected',
    reloadItems
  })
  const actions = usePodChatActions({
    facade,
    chatId,
    scope,
    showToast,
    pickImages: props.pickImages,
    onNoPicker: () => setSheet({ kind: 'attach' }),
    onAnswered: (prompt, unknown) => {
      reloadBots()
      reloadThreads()
      reloadItems()
      reloadNeedsByChat()
      if (unknown && prompt.kind !== 'item-ask') {
        reloadTranscript()
      }
    },
    transcriptRead,
    itemsRead
  })

  // The transcript, then the chat's waiting items; cards answered here read as answered.
  const answeredHere = useMemo(() => podAnsweredHere(actions.answers), [actions.answers])
  const shownTranscript = useMemo(
    () =>
      transcript && {
        ...transcript,
        messages: podShownMessages(transcript.messages, itemAsks, answeredHere, itemsChatId)
      },
    [transcript, itemAsks, answeredHere, itemsChatId]
  )

  // Counts, previews and items follow what the open chat shows.
  usePodConversationReload(transcript, scope, () => {
    reloadBots()
    reloadThreads()
    reloadItems()
  })
  const workspaceId = bot?.workspaceId ?? null
  const loadImage = useCallback(
    (path: string, signal: AbortSignal) => facade.readImage(path, workspaceId, signal),
    [facade, workspaceId]
  )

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
      selectBot(target.id)
      setChatChoice({ botId: target.id, chatId: created })
      setSheet(null)
      reloadThreads()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '新しいチャットを作れませんでした')
    }
  }

  const list = (
    <PodTalkList
      wide={wide}
      bottomInset={props.insets.bottom}
      bots={bots}
      glyphOf={glyphOf}
      pinned={pinned}
      pinnedIds={pinnedIds}
      selectedBotId={wide || mobileView === 'chat' ? selectedBotId : null}
      filter={filter}
      query={query}
      searchOpen={searchOpen}
      host={host}
      loading={botList.loading}
      refreshing={botList.refreshing}
      error={botList.error}
      now={now}
      onSelectBot={selectBot}
      onTogglePin={(botId) => {
        togglePin(botId)
        showToast(pinnedIds.includes(botId) ? 'ピン留めを外しました' : 'ピン留めしました')
      }}
      onFilter={setFilter}
      onQuery={setQuery}
      onOpenSearch={() => setSearchOpen(true)}
      onCloseSearch={() => {
        setSearchOpen(false)
        setQuery('')
        // 実行中 is a chip of the search screen only; 要確認 has its switch on the list too.
        setFilter((current) => (current === 'needs-you' ? current : 'all'))
      }}
      onNewThread={() => void newThread()}
      onOpenHost={() => setSheet({ kind: 'host' })}
      onRefresh={() => {
        botList.refresh()
        reloadThreads()
        retryItems()
      }}
      onRetry={botList.retry}
    />
  )

  const chat = (
    <PodChatPane
      key={scope}
      bot={bot}
      glyphOf={glyphOf}
      thread={thread}
      transcript={shownTranscript}
      error={transcriptError}
      sidebar={wide ? { open: showSidebar, onToggle: () => setSidebarOpen((open) => !open) } : null}
      needsElsewhere={needsElsewhere}
      needsInOtherThreads={otherChats}
      now={now}
      topInset={props.insets.top}
      bottomInset={props.insets.bottom}
      draftText={actions.draft.text}
      draftImages={actions.draft.images}
      sending={actions.sending}
      failed={
        actions.failed && {
          status: actions.failed.status,
          payload: actions.failed.payload,
          message: actions.failed.message,
          onRetry: () => void actions.retryFailed(),
          onRestore: actions.restoreFailed,
          onDiscard: actions.discardFailed
        }
      }
      demo={demo}
      onDraftText={actions.setDraftText}
      onRemoveImage={actions.removeImage}
      onSend={() => void actions.send()}
      onAttach={() => void actions.attach()}
      onBack={() => setMobileView('list')}
      onOpenThreads={() => {
        reloadThreads()
        reloadNeedsByChat()
        setSheet({ kind: 'threads' })
      }}
      onOpenMenu={() => setSheet({ kind: 'menu' })}
      handlers={{
        answers: actions.answers,
        onAnswer: (prompt, pick) => void actions.answer(prompt, pick),
        onOpenVisual: (visual: PodVisualMessage) => {
          if (chatId) {
            openVisual(chatId, visual)
          }
        },
        loadImage,
        onOpenImage: (uri, name) => setSheet({ kind: 'image', uri, name })
      }}
    />
  )

  return (
    <View style={[styles.root, { paddingTop: !wide && showMobileList ? props.insets.top : 0 }]}>
      {wide ? (
        <View style={styles.twoPane}>
          {showSidebar ? (
            <View
              style={[
                styles.listPane,
                {
                  borderRightColor: theme.border,
                  backgroundColor: theme.sidebar,
                  paddingTop: props.insets.top
                }
              ]}
            >
              {list}
            </View>
          ) : null}
          <View style={styles.chatPane}>{chat}</View>
        </View>
      ) : showMobileList ? (
        list
      ) : (
        chat
      )}

      {sheet ? (
        <PodChatSheets
          sheet={sheet}
          bot={bot}
          chatId={chatId}
          botPinned={bot ? pinnedIds.includes(bot.id) : false}
          threads={threads}
          host={host}
          mode={props.mode}
          followingSystem={props.followingSystem}
          now={now}
          bottomInset={props.insets.bottom}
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
          onFollowSystem={() => {
            props.onMode(null)
            setSheet(null)
          }}
          onTogglePin={() => {
            if (bot) {
              togglePin(bot.id)
            }
            setSheet(null)
          }}
          onRefresh={() => {
            botList.retry()
            reloadThreads()
            retryItems()
            // A chat that failed to open opens again; a live one keeps its stream.
            if (transcriptError) {
              reloadTranscript()
            }
            setSheet(null)
          }}
          onRepair={props.onPairScan}
        />
      ) : null}
      <PodToast message={toast} bottom={96 + props.insets.bottom} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  twoPane: { flex: 1, flexDirection: 'row' },
  listPane: { width: POD_LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  chatPane: { flex: 1 }
})
