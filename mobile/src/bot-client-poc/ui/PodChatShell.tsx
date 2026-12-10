import { usePodConversationReload } from './use-pod-conversation-reload'
// PodChat once a desktop is paired (or the demo host stands in): the talk list, the open chat, the
// bot's profile over it, the sheets and the toast, all on the facade's reads. Narrow screens show
// one pane at a time; from POD_TWO_PANE_MIN_WIDTH (an unfolded Fold) the list and the chat sit side
// by side, and the chat's lead pill hides the list to give the chat the whole width.
import { useCallback, useMemo, useState } from 'react'
import { Keyboard, useWindowDimensions } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import {
  podDefaultBot,
  podSelectedBot,
  podShowsBotList,
  type PodListFilter
} from '../core/pod-bot-list'
import { podSwitchableThreads } from '../core/pod-thread-switch'
import { podGroupOf } from '../core/pod-bot-groups'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import type { PodChatAppProps } from './PodChatApp'
import { PodChatArea } from './PodChatArea'
import { PodChatLayout } from './PodChatLayout'
import { PodChatPane } from './PodChatPane'
import { PodChatSheets } from './PodChatSheets'
import { PodOrganizeSheets } from './PodOrganizeSheets'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { PodTalkList } from './PodTalkList'
import { usePodToast } from './PodToast'
import { podCopyText } from './pod-clipboard'
import { isPodOrganizeSheet, type PodOrganizeSheet } from './pod-organize-sheet'
import { POD_TWO_PANE_MIN_WIDTH, type PodThemeMode } from './pod-theme'
import { usePodChatActions } from './use-pod-chat-actions'
import { usePodBots, usePodHost, usePodThreads } from './use-pod-chat-data'
import { usePodChatReads } from './use-pod-chat-reads'
import { usePodThreadCreation } from './use-pod-thread-creation'
import { usePodChatOverlays } from './use-pod-chat-overlays'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'
import { usePodNow } from './use-pod-now'
import { podOrganizeListProps, usePodOrganize } from './use-pod-organize'
import { usePodShownTranscript } from './use-pod-shown-transcript'

export function PodChatShell(
  props: PodChatAppProps & {
    facade: PodChatFacade
    insets: { top: number; bottom: number; left?: number; right?: number }
    mode: PodThemeMode
    followingSystem: boolean
    /** A theme picked for PodChat, or null to follow the system again. */
    onMode: (mode: PodThemeMode | null) => void
  }
) {
  const { facade } = props
  const demo = facade.source === 'mock'
  const { width } = useWindowDimensions()
  const wide = width >= POD_TWO_PANE_MIN_WIDTH
  const host = usePodHost(facade)
  const botList = usePodBots(facade)
  const { bots, reload: reloadBots } = botList
  const { toast, showToast } = usePodToast()
  // Pins, avatars and groups: what the person arranged, kept per host.
  const organize = usePodOrganize({ demo, hostId: host.hostId, botList, options: props, showToast })
  const { pinned, glyphOf } = organize
  const fallbackBot = useMemo(() => podDefaultBot(bots, pinned), [bots, pinned])
  const [requestedBotId, setSelectedBotId] = useState<string | null>(props.initialBotId ?? null)
  const [chatChoice, setChatChoice] = useState<{ botId: string; chatId: string } | null>(null)
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(props.initialView ?? 'list')
  const [filter, setFilter] = useState<PodListFilter>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // The bot whose profile is open over its chat; another bot's chat never shows it.
  const [profileBotId, setProfileBotId] = useState<string | null>(null)
  const [chatSearchScope, setChatSearchScope] = useState<string | null>(null)
  const overlays = usePodChatOverlays(facade, setProfileBotId)
  const { menu, setMenu, closeMenu, sheet, setSheet, openHost, openProfile, prepareSheet } =
    overlays
  const now = usePodNow()

  const bot = podSelectedBot(bots, requestedBotId, wide ? fallbackBot : null)
  const selectedBotId = bot?.id ?? null
  const showSidebar = podShowsBotList(sidebarOpen, bot)
  const showMobileList = mobileView === 'list' || !bot
  const profileShown = bot !== null && profileBotId === bot.id
  const backToList = () => (wide ? setSidebarOpen(true) : setMobileView('list'))
  usePodDismiss((wide ? !showSidebar : !showMobileList) ? backToList : null, POD_LAYER.screen)

  if (!botList.loading && !botList.error && requestedBotId !== selectedBotId) {
    setSelectedBotId(selectedBotId)
    setChatChoice(null)
    setProfileBotId(null)
    setMenu(null)
    setMobileView('list')
  }

  const { threads, reload: reloadThreads } = usePodThreads(facade, selectedBotId)
  const homeThread = threads.find((thread) => thread.home) ?? null
  const chatId =
    (chatChoice && chatChoice.botId === selectedBotId ? chatChoice.chatId : null) ??
    homeThread?.chatId ??
    bot?.homeChatId ??
    null
  const switchable = podSwitchableThreads(threads, bot?.homeChatId ?? null, chatId)
  const thread = switchable.find((each) => each.chatId === chatId) ?? null
  const itemsChatId = threads.find((each) => each.chatId === chatId)?.itemsChatId ?? null
  const scope = JSON.stringify([selectedBotId, chatId])
  const chatSearchOpen = chatSearchScope === scope && (wide || !showMobileList)
  const screen = JSON.stringify([
    scope,
    wide,
    mobileView,
    sidebarOpen,
    profileBotId,
    sheet?.kind,
    searchOpen,
    chatSearchOpen
  ])
  const reads = usePodChatReads({
    facade,
    selectedBotId,
    chatId,
    itemsChatId,
    bot,
    bots,
    connected: host.state === 'connected'
  })
  const actions = usePodChatActions({
    facade,
    chatId,
    scope,
    showToast,
    pickImages: props.pickImages,
    onNoPicker: () => {
      Keyboard.dismiss()
      setSheet({ kind: 'attach' })
    },
    onAnswered: (prompt, unknown) => {
      reloadBots()
      reloadThreads()
      reads.reloadItems()
      reads.reloadNeedsByChat()
      if (unknown && prompt.kind !== 'item-ask') {
        reads.reloadTranscript()
      }
    },
    transcriptRead: reads.transcriptRead,
    itemsRead: reads.itemsRead
  })

  const shownTranscript = usePodShownTranscript(reads, actions.answers, itemsChatId)

  // Counts, previews and items follow what the open chat shows.
  usePodConversationReload(reads.transcript, scope, () => {
    reloadBots()
    reloadThreads()
    reads.reloadItems()
  })
  const workspaceId = bot?.workspaceId ?? null
  const loadImage = useCallback(
    (path: string, signal: AbortSignal) => facade.readImage(path, workspaceId, signal),
    [facade, workspaceId]
  )

  const selectBot = (botId: string) => {
    closeMenu()
    setProfileBotId(null)
    if (showMobileList && !wide) {
      setChatSearchScope(null)
    }
    setSelectedBotId(botId)
    setChatChoice(null)
    setMobileView('chat')
  }

  const { creatingThread, newThread } = usePodThreadCreation({
    facade,
    targetId: bot?.id ?? fallbackBot?.id ?? null,
    selectedBotId,
    screen,
    reloadThreads,
    showToast,
    onCreated: (botId, created) => {
      reloadBots()
      selectBot(botId)
      setChatChoice({ botId, chatId: created })
      setSheet(null)
    }
  })

  const openThreads = (origin: PodFocusTarget) => {
    prepareSheet(origin)
    if (bot) {
      setSheet({ kind: 'threads', botId: bot.id })
    }
  }
  const refresh = () => {
    botList.retry()
    reloadThreads()
    reads.retryItems()
    // A chat that failed to open opens again; a live one keeps its stream.
    if (reads.transcriptError) {
      reads.reloadTranscript()
    }
  }
  const openOrganize = (next: PodOrganizeSheet, origin: PodFocusTarget) => {
    prepareSheet(origin)
    setSheet(next)
  }
  const openBotProfile = (botId: string) => {
    selectBot(botId)
    setSheet(null)
    openProfile(botId, overlays.sheetOrigin.current)
  }
  const setTheme = (choice: PodThemeChoice) => props.onMode(choice === 'system' ? null : choice)

  const list = (
    <PodTalkList
      wide={wide}
      bottomInset={props.insets.bottom}
      bots={bots}
      {...podOrganizeListProps(organize, openOrganize)}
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
      onOpenHost={(event) => openHost(podPressOrigin(event))}
      creatingThread={creatingThread}
      onRefresh={() => {
        botList.refresh()
        reloadThreads()
        reads.retryItems()
      }}
      onRetry={botList.retry}
    />
  )

  const sheetBot =
    sheet?.kind === 'threads' ? (bots.find((each) => each.id === sheet.botId) ?? null) : bot
  const pickThread = (botId: string, picked: string) => {
    selectBot(botId)
    setChatChoice({ botId, chatId: picked })
    setSheet(null)
  }
  const paneInsets = {
    topInset: props.insets.top,
    bottomInset: props.insets.bottom,
    leftInset: wide && showSidebar ? 0 : (props.insets.left ?? 0),
    rightInset: props.insets.right ?? 0
  }
  const chat = (
    <PodChatPane
      key={scope}
      bot={bot}
      glyphOf={glyphOf}
      thread={thread}
      transcript={shownTranscript}
      error={reads.transcriptError}
      sidebar={wide ? { open: showSidebar, onToggle: () => setSidebarOpen((open) => !open) } : null}
      needsElsewhere={reads.needsElsewhere}
      threads={switchable}
      counts={reads.counts}
      onPickThread={(picked) => bot && pickThread(bot.id, picked)}
      now={now}
      {...paneInsets}
      menu={menu?.kind === 'chat' ? menu : null}
      onOpenMenu={(origin) => setMenu({ kind: 'chat', origin })}
      onCloseMenu={closeMenu}
      creatingThread={creatingThread}
      onSearchOpen={(open) => setChatSearchScope(open ? scope : null)}
      draftText={actions.draft.text}
      draftImages={actions.draft.images}
      sending={actions.sending}
      picker={actions.picker}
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
      onAttach={(event) => {
        overlays.sheetOrigin.current = podPressOrigin(event)
        void actions.attach()
      }}
      onBack={() => setMobileView('list')}
      onOpenThreads={openThreads}
      onOpenProfile={(origin) => openProfile(selectedBotId, origin)}
      pinned={bot !== null && organize.pinnedIds.includes(bot.id)}
      onTogglePin={() => bot && organize.togglePin(bot.id)}
      onOpenGroup={(origin) => bot && openOrganize({ kind: 'group-pick', botId: bot.id }, origin)}
      onNewThread={() => void newThread()}
      onRefresh={() => {
        refresh()
        showToast('一覧を更新しています')
      }}
      handlers={{
        answers: actions.answers,
        onAnswer: (prompt, pick) => void actions.answer(prompt, pick),
        onOpenVisual: (visual, event) => overlays.openVisual(chatId, visual, event),
        onOpenImage: overlays.openImage,
        loadImage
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
              pinned: organize.pinnedIds.includes(bot.id),
              groupName: podGroupOf(organize.groups, bot.id)?.name ?? null,
              chatCount: threads.length > 0 ? threads.length : null,
              host,
              mode: props.mode,
              followingSystem: props.followingSystem,
              demo,
              ...paneInsets,
              origin: overlays.profileOrigin.current,
              menu: menu?.kind === 'profile' ? menu : null,
              onOpenMenu: (origin) => setMenu({ kind: 'profile', origin }),
              onCloseMenu: closeMenu,
              creatingThread,
              toast,
              onBack: () => setProfileBotId(null),
              onOpenThreads: (event) => openThreads(podPressOrigin(event)),
              onOpenHost: (event) => openHost(podPressOrigin(event)),
              onTogglePin: () => organize.togglePin(bot.id),
              onOpenAvatar: (event) =>
                openOrganize({ kind: 'avatar', botId: bot.id }, podPressOrigin(event)),
              onOpenGroup: (event) =>
                openOrganize({ kind: 'group-pick', botId: bot.id }, podPressOrigin(event)),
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
    <PodChatLayout
      wide={wide}
      showSidebar={showSidebar}
      showMobileList={showMobileList}
      topInset={props.insets.top}
      bottomInset={props.insets.bottom}
      list={list}
      chat={chatArea}
      toast={profileShown ? null : toast}
      onCloseMenu={menu ? closeMenu : null}
      sheet={
        sheet === null ? null : isPodOrganizeSheet(sheet) ? (
          <PodOrganizeSheets
            {...{ sheet, organize, bots, creatingThread, filter, query, searchOpen }}
            topInset={props.insets.top}
            bottomInset={props.insets.bottom}
            origin={overlays.sheetOrigin.current}
            onSheet={setSheet}
            onNewThread={(botId) => void newThread(botId)}
            onOpenThreads={(botId) => setSheet({ kind: 'threads', botId })}
            onOpenProfile={openBotProfile}
          />
        ) : (
          <PodChatSheets
            {...{ sheet, facade, host, now, creatingThread }}
            bot={sheetBot}
            chatId={sheetBot?.id === selectedBotId && (wide || !showMobileList) ? chatId : null}
            mode={props.mode}
            followingSystem={props.followingSystem}
            topInset={props.insets.top}
            bottomInset={props.insets.bottom}
            origin={overlays.sheetOrigin.current}
            onClose={() => setSheet(null)}
            onPickThread={(picked) => sheetBot && pickThread(sheetBot.id, picked)}
            onNewThread={() => void newThread(sheetBot?.id)}
            onTheme={setTheme}
            onRefresh={() => {
              refresh()
              setSheet(null)
            }}
            onRepair={props.onPairScan}
          />
        )
      }
    />
  )
}
