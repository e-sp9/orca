// PodChat once a desktop is paired (or the demo host stands in): the talk list, the open chat, the
// bot's profile over it, the sheets (the host's AI usage among them) and the toast, all on the
// facade's reads. Narrow screens show one pane at a time; from POD_TWO_PANE_MIN_WIDTH (an unfolded
// Fold) the list and the chat sit side by side, and the chat's lead pill hides the list to give
// the chat the whole width.
import { useMemo, useState } from 'react'
import { Keyboard, useWindowDimensions } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodThread } from '../core/pod-chat-model'
import type { PodThreadShelf } from '../core/pod-thread-shelves'
import {
  podDefaultBot,
  podSelectedBot,
  podShowsBotList,
  type PodListFilter
} from '../core/pod-bot-list'
import { podGroupOf } from '../core/pod-bot-groups'
import type { PodThemeChoice } from '../core/pod-bot-profile'
import type { PodChatAppProps } from './PodChatApp'
import { PodChatArea } from './PodChatArea'
import { PodChatLayout } from './PodChatLayout'
import { PodChatPane } from './PodChatPane'
import type { PodChatSheet } from './PodChatSheets'
import { PodChatShellSheets } from './PodChatShellSheets'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { PodTalkList } from './PodTalkList'
import { usePodToast } from './PodToast'
import { podCopyText } from './pod-clipboard'
import { podNewFlowOpen } from './pod-new-sheet'
import { POD_TWO_PANE_MIN_WIDTH, type PodThemeMode } from './pod-theme'
import { usePodChatActions } from './use-pod-chat-actions'
import { usePodBots } from './use-pod-bots'
import { usePodImageLoader } from './use-pod-chat-sheet'
import { usePodHost } from './use-pod-chat-data'
import { usePodChatReads } from './use-pod-chat-reads'
import { usePodChatThreads } from './use-pod-chat-threads'
import { usePodChatTidy } from './use-pod-chat-tidy'
import { usePodConversationReload } from './use-pod-conversation-reload'
import { usePodChatOverlays } from './use-pod-chat-overlays'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'
import { usePodNewFlow } from './use-pod-new-flow'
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
  const { toast, toastAction, showToast } = usePodToast()
  // Pins, avatars and groups: what the person arranged, kept per host.
  const organize = usePodOrganize({ facade, host, botList, options: props, showToast })
  const { pinned, glyphOf } = organize
  const fallbackBot = useMemo(() => podDefaultBot(bots, pinned), [bots, pinned])
  const [requestedBotId, setSelectedBotId] = useState<string | null>(props.initialBotId ?? null)
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(props.initialView ?? 'list')
  const [filter, setFilter] = useState<PodListFilter>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // The bot whose profile is open over its chat; another bot's chat never shows it.
  const [profileBotId, setProfileBotId] = useState<string | null>(null)
  const [chatSearchScope, setChatSearchScope] = useState<string | null>(null)
  const now = usePodNow()
  const overlays = usePodChatOverlays(facade, setProfileBotId, { host, now, showToast })
  const { menu, setMenu, closeMenu, sheet, setSheet, openHost, openProfile, prepareSheet, usage } =
    overlays

  const bot = podSelectedBot(bots, requestedBotId, wide ? fallbackBot : null)
  const selectedBotId = bot?.id ?? null
  const threadState = usePodChatThreads(facade, bot, botList.readThreads)
  const { thread, chatId, itemsChatId, resetChoice, pickChoice, addCreated } = threadState
  const { reload: reloadThreads } = threadState.history
  const showSidebar = podShowsBotList(sidebarOpen, bot)
  const showMobileList = mobileView === 'list' || !bot
  const profileShown = bot !== null && profileBotId === bot.id
  const backToList = () => (wide ? setSidebarOpen(true) : setMobileView('list'))
  usePodDismiss((wide ? !showSidebar : !showMobileList) ? backToList : null, POD_LAYER.screen)

  if (!botList.loading && !botList.error && requestedBotId !== selectedBotId) {
    setSelectedBotId(selectedBotId)
    resetChoice()
    setProfileBotId(null)
    setMenu(null)
    setMobileView('list')
  }

  const scope = JSON.stringify([selectedBotId, chatId])
  const screen = JSON.stringify([
    scope,
    wide,
    mobileView,
    sidebarOpen,
    profileBotId,
    sheet?.kind,
    searchOpen,
    chatSearchScope === scope && (wide || !showMobileList)
  ])
  const reads = usePodChatReads({
    facade,
    selectedBotId,
    chatId,
    itemsChatId,
    bot,
    botList,
    reloadThreads: threadState.reloadLive,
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
      botList.reloadLive(selectedBotId)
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

  // The open bot's chats by shelf with what this phone hid and opened: every count goes by them.
  const tidy = usePodChatTidy({
    facade,
    hostId: host.hostId,
    botList,
    selectedBotId,
    threads: threadState,
    counts: reads.counts,
    deleteAvailability: props.deleteAvailability,
    showToast,
    closeMenu
  })
  const { countedBots, shelves } = tidy

  // Counts, previews and items follow what the open chat shows.
  usePodConversationReload(reads.transcript, scope, () => {
    botList.reloadLive(selectedBotId)
    reloadThreads()
    reads.reloadItems()
  })
  const workspaceId = bot?.workspaceId ?? null
  const loadImage = usePodImageLoader(facade, workspaceId, chatId)

  const selectBot = (botId: string) => {
    closeMenu()
    setProfileBotId(null)
    if (showMobileList && !wide) {
      setChatSearchScope(null)
    }
    setSelectedBotId(botId)
    resetChoice()
    setMobileView('chat')
  }

  const onCreated = (botId: string, created: string) => {
    reloadBots()
    selectBot(botId)
    addCreated(botId, created)
    // Made here: it stays open as this phone's tab until it is closed, hidden or deleted.
    tidy.marks.keep(botId, [created])
    setSheet(null)
    tidy.close()
  }
  const { creatingThread, newThread, newBots, showMadeSection } = usePodNewFlow(
    { facade, host, botList, countedBots, organize, selectedBotId, screen },
    { filter, setFilter, reloadThreads, showToast, onCreated }
  )

  const showThreads = (botId: string, origin?: PodFocusTarget) => {
    if (origin !== undefined) {
      prepareSheet(origin)
    }
    if (botId === selectedBotId) {
      reloadThreads()
      reads.reloadNeedsByChat()
    }
    setSheet({ kind: 'threads', botId })
  }
  const openThreads = (origin: PodFocusTarget) => bot && showThreads(bot.id, origin)
  const refresh = () => {
    botList.retry()
    reloadThreads()
    reads.retryItems()
    // A chat that failed to open opens again; a live one keeps its stream.
    if (reads.transcriptError) {
      reads.reloadTranscript()
    }
  }
  const openSheet = (next: PodChatSheet, origin: PodFocusTarget) => {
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
      {...{ wide, covered: sheet !== null || menu !== null, usage: usage.list }}
      bottomInset={props.insets.bottom}
      bots={countedBots}
      {...podOrganizeListProps(organize, openSheet)}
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
      onOpenNew={(event) => openSheet({ kind: 'new' }, podPressOrigin(event))}
      newOpen={podNewFlowOpen(sheet)}
      onOpenHost={(event) => openHost(podPressOrigin(event))}
      onRefresh={() => {
        botList.refresh()
        reloadThreads()
        reads.retryItems()
      }}
      onRetry={botList.retry}
    />
  )

  /** Opens a chat. One from the history or the hidden ones becomes an open tab on this phone. */
  const pickThread = (botId: string, picked: PodThread, shelf: PodThreadShelf = 'open') => {
    tidy.markPicked(botId, picked, shelf)
    selectBot(botId)
    pickChoice(botId, picked)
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
      chatCount={tidy.chatCount}
      quick={{
        threads: shelves.open,
        pastCount: shelves.past.length,
        counts: reads.counts,
        onPick: (picked) => bot && pickThread(bot.id, picked),
        onActions: (picked, origin) => bot && tidy.open(bot.id, picked, origin)
      }}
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
      canCompose={actions.canCompose}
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
      onOpenGroup={(origin) => bot && openSheet({ kind: 'group-pick', botId: bot.id }, origin)}
      onNewThread={() => bot && void newThread(bot.id)}
      onRefresh={() => {
        refresh()
        showToast('一覧を更新しています')
      }}
      onOpenUsage={usage.openFromMenu}
      handlers={{
        answers: actions.answers,
        onAnswer: (prompt, pick) => void actions.answer(prompt, pick),
        onOpenVisual: (visual, event) => overlays.openVisual(chatId, visual, event, workspaceId),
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
              ...organize.lookOf(bot),
              pinned: organize.pinnedIds.includes(bot.id),
              groupName: podGroupOf(organize.groups, bot.id)?.name ?? null,
              chatCount: tidy.threadsRead ? shelves.open.length : null,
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
              toastAction,
              onBack: () => setProfileBotId(null),
              onOpenThreads: (event) => openThreads(podPressOrigin(event)),
              onOpenHost: (event) => openHost(podPressOrigin(event)),
              onTogglePin: () => organize.togglePin(bot.id),
              onOpenAvatar: (event) =>
                openSheet({ kind: 'avatar', botId: bot.id }, podPressOrigin(event)),
              onOpenGroup: (event) =>
                openSheet({ kind: 'group-pick', botId: bot.id }, podPressOrigin(event)),
              onNewThread: () => void newThread(bot.id),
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

  const sheets = (
    <PodChatShellSheets
      {...{ sheet, organize, tidy, facade, host, bot, now, creatingThread, filter, query }}
      {...{ searchOpen, mode: props.mode, followingSystem: props.followingSystem, usage }}
      history={threadState.history}
      threadCounts={reads}
      visibleChatId={wide || !showMobileList ? chatId : null}
      insets={props.insets}
      origin={overlays.sheetOrigin.current}
      onSheet={setSheet}
      newBots={newBots}
      onNewThread={(botId) => void newThread(botId)}
      onSectionMade={showMadeSection}
      onOpenThreads={showThreads}
      onOpenProfile={openBotProfile}
      onPickThread={pickThread}
      onTheme={setTheme}
      onRefresh={refresh}
      onRepair={props.onPairScan}
    />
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
      toastAction={toastAction}
      onCloseMenu={menu ? closeMenu : null}
      sheet={sheet === null && tidy.shown === null ? null : sheets}
    />
  )
}
