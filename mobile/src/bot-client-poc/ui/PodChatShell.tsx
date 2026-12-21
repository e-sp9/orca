import { chatJa } from '../locales/pod-chat-ja'
import { usePodUnread } from './use-pod-unread'
// PodChat once a desktop is paired (or the demo host stands in): the talk list, the open chat, the
// bot's profile over it, the sheets (the host's AI usage among them) and the toast, all on the
// facade's reads. Narrow screens show one pane at a time; from POD_TWO_PANE_MIN_WIDTH (an unfolded
// Fold) the list and the chat sit side by side, and the chat's lead pill hides the list to give
// the chat the whole width.
import { useMemo, useState } from 'react'
import { Keyboard, useWindowDimensions } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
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
import { PodConnectionNotice } from './PodBotsFailure'
import { PodChatPane } from './PodChatPane'
import { PodChatShellSheets } from './PodChatShellSheets'
import { podPressOrigin } from './PodOverlay'
import { PodTalkList } from './PodTalkList'
import { usePodToast } from './PodToast'
import { PodBotCardContext, usePodCardScope } from './PodBotCardView'
import { podCopyText } from './pod-clipboard'
import { podNewFlowOpen } from './pod-new-sheet'
import { POD_TWO_PANE_MIN_WIDTH, type PodThemeMode } from './pod-theme'
import { usePodChatActions } from './use-pod-chat-actions'
import { usePodChatNavigation } from './use-pod-chat-navigation'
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
  const { bots } = botList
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
  const { menu, setMenu, closeMenu, sheet, setSheet, openHost, openProfile, usage } = overlays

  const bot = podSelectedBot(bots, requestedBotId, wide ? fallbackBot : null)
  const selectedBotId = bot?.id ?? null
  const threadState = usePodChatThreads(facade, bot, botList.readThreads)
  const { thread, chatId, itemsChatId, resetChoice } = threadState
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
    connected: host.state === 'connected',
    // The profile covers the chat: nothing in it is read, and what was being read stops.
    chatOnScreen: (wide || !showMobileList) && !profileShown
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

  const showBot = (botId: string) => {
    closeMenu()
    setProfileBotId(null)
    if (showMobileList && !wide) {
      setChatSearchScope(null)
    }
    setSelectedBotId(botId)
    resetChoice()
    setMobileView('chat')
  }

  const {
    selectBot,
    elsewhere,
    onElsewhere,
    pickThread,
    onCreated,
    showThreads,
    openThreads,
    openSheet,
    openBotProfile,
    refresh,
    notifications
  } = usePodChatNavigation(
    props,
    {
      botList,
      bot,
      visible: wide || !showMobileList,
      threadState,
      reads,
      overlays,
      tidy,
      showToast
    },
    showBot,
    () => {
      setChatSearchScope(null)
      setSearchOpen(false)
      setFilter('all')
      setQuery('')
    },
    () => {
      setProfileBotId(null)
      backToList()
    }
  )
  const { creatingThread, newThread, newBots, showMadeSection } = usePodNewFlow(
    { facade, host, botList, countedBots, organize, selectedBotId, screen },
    { filter, setFilter, reloadThreads, showToast, onCreated }
  )

  const setTheme = (choice: PodThemeChoice) => props.onMode(choice === 'system' ? null : choice)

  const unread = usePodUnread(
    host,
    demo,
    botList,
    (wide || !showMobileList) && shownTranscript ? selectedBotId : null
  )
  const list = (
    <PodTalkList
      {...{ wide, covered: sheet !== null || menu !== null, usage: usage.list }}
      bottomInset={props.insets.bottom}
      bots={countedBots}
      {...{ unread, demo, filter, query, searchOpen, host, now }}
      {...podOrganizeListProps(organize, openSheet)}
      selectedBotId={wide || mobileView === 'chat' ? selectedBotId : null}
      loading={botList.loading}
      refreshing={botList.refreshing}
      error={botList.error}
      onSelectBot={selectBot}
      onFilter={setFilter}
      onQuery={setQuery}
      onOpenSearch={() => setSearchOpen(true)}
      onCloseSearch={() => {
        setSearchOpen(false)
        setQuery('')
        // 実行中 is a chip of the search screen only; Needs you has its switch on the list too.
        setFilter((current) => (current === 'needs-you' ? current : 'all'))
      }}
      onOpenNew={(event) => openSheet({ kind: 'new' }, podPressOrigin(event))}
      newOpen={podNewFlowOpen(sheet)}
      onNotifications={
        notifications
          ? (event) => openSheet({ kind: 'notifications' }, podPressOrigin(event))
          : undefined
      }
      onOpenHost={(event) => openHost(podPressOrigin(event))}
      onRefresh={() => {
        botList.refresh()
        reloadThreads()
        reads.retryItems()
      }}
      onRetry={botList.retry}
    />
  )

  const { top, bottom, left = 0, right = 0 } = props.insets
  const paneLeft = wide && showSidebar ? 0 : left
  const chat = (
    <PodChatPane
      key={scope}
      {...{ bot, glyphOf, thread, now, creatingThread, demo }}
      transcript={shownTranscript}
      error={reads.transcriptError}
      connectionNotice={
        host.state !== 'connected' && (!wide || !showSidebar) ? (
          <PodConnectionNotice
            compact
            host={host}
            failed={!!botList.error}
            onRetry={refresh}
            onOpenHost={(event) => openHost(podPressOrigin(event))}
          />
        ) : null
      }
      sidebar={wide ? { open: showSidebar, onToggle: () => setSidebarOpen((open) => !open) } : null}
      needsElsewhere={reads.needsElsewhere}
      elsewhere={elsewhere.link}
      quick={{
        threads: shelves.open,
        pastCount: shelves.past.length,
        counts: reads.counts,
        onPick: (picked) => bot && pickThread(bot.id, picked),
        onActions: (picked, origin) => bot && tidy.open(bot.id, picked, origin)
      }}
      insets={{ top, bottom, left: paneLeft, right }}
      menu={menu?.kind === 'chat' ? menu : null}
      onOpenMenu={(origin) => setMenu({ kind: 'chat', origin })}
      onCloseMenu={closeMenu}
      onSearchOpen={(open) => setChatSearchScope(open ? scope : null)}
      {...{ draftText: actions.draft.text, draftImages: actions.draft.images }}
      {...{ sending: actions.sending, canCompose: actions.canCompose, picker: actions.picker }}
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
      {...{ onDraftText: actions.setDraftText, onRemoveImage: actions.removeImage }}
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
        showToast(chatJa.refreshing)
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

  const cardScope = usePodCardScope(bot, bots, facade.botCards, chatId, host.epoch)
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
              topInset: top,
              bottomInset: bottom,
              leftInset: paneLeft,
              rightInset: right,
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
      {...{ elsewhere, onElsewhere, notifications, toast, toastAction }}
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
      {...{ wide, showSidebar, showMobileList, list, toastAction }}
      topInset={props.insets.top}
      bottomInset={props.insets.bottom}
      chat={<PodBotCardContext.Provider value={cardScope}>{chatArea}</PodBotCardContext.Provider>}
      toast={profileShown || sheet?.kind === 'needs-elsewhere' ? null : toast}
      onCloseMenu={menu ? closeMenu : null}
      sheet={sheet === null && tidy.shown === null ? null : sheets}
    />
  )
}
