// PodChat once a desktop is paired (or the demo host stands in): the talk list, the open chat, the
// bot's profile over it, the sheets and the toast, all on the facade's reads. Narrow screens show
// one pane at a time; from POD_TWO_PANE_MIN_WIDTH (an unfolded Fold) the list and the chat sit side
// by side, and the chat's lead pill hides the list to give the chat the whole width.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodVisualMessage } from '../core/pod-chat-model'
import {
  podGlyphAssignments,
  podGlyphFor,
  podSelectedBot,
  podShowsBotList,
  podPinnedBots,
  type PodListFilter
} from '../core/pod-bot-list'
import { podAnsweredHere } from '../core/pod-answer-state'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import { podShownMessages } from '../core/pod-shown-messages'
import type { PodChatAppProps } from './PodChatApp'
import { PodChatArea } from './PodChatArea'
import { PodChatPane } from './PodChatPane'
import { PodChatSheets } from './PodChatSheets'
import { PodTalkList } from './PodTalkList'
import { PodToast, usePodToast } from './PodToast'
import { podCopyText } from './pod-clipboard'
import {
  POD_LIST_PANE_WIDTH,
  POD_TWO_PANE_MIN_WIDTH,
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
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'
import { podAsyncPinnedStore, podDemoPinnedStore, usePodPinned } from './use-pod-pinned'

export function PodChatShell(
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
  // The bot whose profile is open over its chat; another bot's chat never shows it.
  const [profileBotId, setProfileBotId] = useState<string | null>(null)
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
  const profileShown = bot !== null && profileBotId === bot.id
  // Android's back on a phone's chat goes to the list, as the lead pill does.
  usePodDismiss(!wide && !showMobileList ? () => setMobileView('list') : null, POD_LAYER.screen)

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
      setProfileBotId(null)
      reloadThreads()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : '新しいチャットを作れませんでした')
    }
  }

  const openThreads = () => {
    reloadThreads()
    reloadNeedsByChat()
    setSheet({ kind: 'threads' })
  }
  const refresh = () => {
    botList.retry()
    reloadThreads()
    retryItems()
    // A chat that failed to open opens again; a live one keeps its stream.
    if (transcriptError) {
      reloadTranscript()
    }
  }
  const toggleBotPin = (botId: string) => {
    togglePin(botId)
    showToast(pinnedIds.includes(botId) ? 'ピン留めを外しました' : 'ピン留めしました')
  }
  const setTheme = (choice: PodThemeChoice) => props.onMode(choice === 'system' ? null : choice)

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
      onTogglePin={toggleBotPin}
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
      onOpenThreads={openThreads}
      onOpenProfile={() => {
        Keyboard.dismiss()
        setProfileBotId(selectedBotId)
      }}
      onNewThread={() => void newThread()}
      onRefresh={() => {
        refresh()
        showToast('一覧を更新しています')
      }}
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

  const chatArea = (
    <PodChatArea
      profile={
        profileShown && bot
          ? {
              bot,
              glyph: glyphOf(bot),
              pinned: pinnedIds.includes(bot.id),
              chatCount: threads.length > 0 ? threads.length : null,
              host,
              mode: props.mode,
              followingSystem: props.followingSystem,
              demo,
              topInset: props.insets.top,
              bottomInset: props.insets.bottom,
              onBack: () => setProfileBotId(null),
              onOpenThreads: openThreads,
              onOpenHost: () => setSheet({ kind: 'host' }),
              onTogglePin: () => toggleBotPin(bot.id),
              onNewThread: () => void newThread(),
              onTheme: setTheme,
              onCopyId: () =>
                void podCopyText(bot.id).then((copied) =>
                  showToast(copied ? 'Bot ID をコピーしました' : 'コピーできませんでした')
                )
            }
          : null
      }
    >
      {chat}
    </PodChatArea>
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
          {chatArea}
        </View>
      ) : showMobileList ? (
        list
      ) : (
        chatArea
      )}

      {sheet ? (
        <PodChatSheets
          sheet={sheet}
          bot={bot}
          chatId={chatId}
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
            setProfileBotId(null)
          }}
          onNewThread={() => void newThread()}
          onOpenProfile={() => {
            setSheet(null)
            setProfileBotId(selectedBotId)
          }}
          onTheme={setTheme}
          onRefresh={() => {
            refresh()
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
  listPane: { width: POD_LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth * 2 }
})
