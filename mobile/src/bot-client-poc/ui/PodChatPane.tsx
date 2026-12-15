// One conversation: the floating header (PodChatHeader) over the messages, and the composer at the
// bottom. A chip leads back to earlier questions in the pending group, and a button brings a
// chat scrolled well up back to its newest row. The header's … opens the chat's menu right under
// it; "チャット内を検索" puts a search row under the header that scrolls to each hit.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ScrollViewProps
} from 'react-native'
import type {
  PodBot,
  PodGlyph,
  PodImageDraft,
  PodPickerState,
  PodThread,
  PodTranscript
} from '../core/pod-chat-model'
import { podTimeline } from '../core/pod-timeline'
import { podJumpOffset, type PodRowBox } from '../core/pod-waiting-jump'
import { PodBotGlyph } from './PodBotGlyph'
import { POD_CHAT_HEADER_ROW, PodChatHeader } from './PodChatHeader'
import { PodQuickThreads, POD_QUICK_HEIGHT, type PodQuickThreadsProps } from './PodQuickThreads'
import { PodChatMenu } from './PodChatMenu'
import { POD_CHAT_SEARCH_ROW, PodChatSearchBar } from './PodChatSearchBar'
import { PodFade, podFadeStops } from './PodFade'
import { ChatComposer, type PodDraftText, type PodFailedSend } from './PodComposer'
import { PodTimelineView, type PodMessageHandlers } from './PodMessageViews'
import { POD_LIST_PANE_WIDTH, PodThemeContext, podChatTheme, usePodTheme } from './pod-theme'
import { usePodChatFollow } from './use-pod-chat-follow'
import { usePodChatSearch } from './use-pod-chat-search'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'
import { usePodKeyboardHeight } from './use-pod-keyboard'
import { POD_WAITING_CHIP_ROW, PodWaitingChip, usePodWaitingJumps } from './PodWaitingChip'
import { PodOverlayBackground, podPressOrigin, type PodFocusTarget } from './PodOverlay'
import { podChatPaneStyles } from './pod-chat-pane-styles'
import { PodWorking } from './PodWorking'
import { PodWorkerBar, usePodWorkerDock } from './PodWorkerBar'
import { PodJumpLatest } from './PodJumpLatest'

export type PodChatPaneProps = {
  bot: PodBot | null
  glyphOf: (bot: PodBot) => PodGlyph
  thread: PodThread | null
  transcript: PodTranscript | null
  error: string | null
  connectionNotice?: React.ReactNode
  /** Beside the list (two panes): the lead pill shows or hides the list instead of going back. */
  sidebar: { open: boolean; onToggle: () => void } | null
  /** What waits on the person outside this chat; the lead pill carries the count. */
  needsElsewhere: number
  /** Its open chats (the open ones once read; the list's count until then): over one, or with
   *  another chat shown, the quick bar shows. */
  chatCount: number
  /** The quick bar's open chats and counts, and what a tap or a long press on a tab does (a long
   *  press opens the chat's tidy-up sheet, the … menu's too). */
  quick: Pick<PodQuickThreadsProps, 'threads' | 'pastCount' | 'counts' | 'onPick' | 'onActions'>
  now: number
  insets: { top: number; bottom: number; left: number; right: number }
  menu: { origin: PodFocusTarget } | null
  onOpenMenu: (origin: PodFocusTarget) => void
  onCloseMenu: () => void
  creatingThread: boolean
  onSearchOpen: (open: boolean) => void
  draftText: PodDraftText
  draftImages: readonly PodImageDraft[]
  sending: boolean
  canCompose: boolean
  /** Picked pictures are still being read for the draft. */
  picker: PodPickerState
  /** A message that failed while a newer draft was being written. */
  failed: PodFailedSend | null
  /** Running on the in-memory host: the header carries the DEMO tag. */
  demo: boolean
  onDraftText: (text: string) => void
  onRemoveImage: (id: string) => void
  onSend: () => void
  onAttach: (event: GestureResponderEvent) => void
  onBack: () => void
  onOpenThreads: (origin: PodFocusTarget) => void
  onOpenProfile: (origin: PodFocusTarget) => void
  /** The person pinned this bot. */
  pinned: boolean
  onTogglePin: () => void
  onOpenGroup: (origin: PodFocusTarget) => void
  onNewThread: () => void
  /** Reads the bot list, the chats and the waiting items again. */
  onRefresh: () => void
  /** Opens 使用量とリミット; absent where the host tells no usage. */
  onOpenUsage?: (origin: PodFocusTarget) => void
  handlers: PodMessageHandlers
}

const DOCK_FADE = 44
/** The room between the chat and the dock's first row. */
const DOCK_TOP = 8
/** The search row and the room above it, under the header. */
const SEARCH_BAND = POD_CHAT_SEARCH_ROW + 8

export function PodChatPane(props: PodChatPaneProps) {
  const theme = usePodTheme()
  const glyph = props.bot ? props.glyphOf(props.bot) : null
  // The open bot lends its colour to this chat's send arrow and, in Dark, to your own bubbles.
  const chatTheme = useMemo(
    () => (glyph ? podChatTheme(theme, glyph.color) : theme),
    [theme, glyph?.color]
  )
  if (!props.bot || !glyph) {
    return (
      <View style={[paneStyles.empty, { backgroundColor: theme.bg }]}>
        <Text style={{ color: theme.ink3, fontSize: 14 }}>Bot を選ぶと会話が開きます</Text>
      </View>
    )
  }
  return (
    <PodThemeContext.Provider value={chatTheme}>
      <ChatPane {...props} bot={props.bot} glyph={glyph} />
    </PodThemeContext.Provider>
  )
}

const paneStyles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }
})

function ChatPane(props: PodChatPaneProps & { bot: PodBot; glyph: PodGlyph }) {
  const theme = usePodTheme()
  const styles = useMemo(() => podChatPaneStyles(theme, DOCK_TOP), [theme])
  const scroll = useRef<ScrollViewInstance | null>(null)
  const keyboard = usePodKeyboardHeight()
  const composerFocused = useRef(false)
  const [composerHeight, setComposerHeight] = useState(54)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const notice = props.error ?? (!props.transcript ? '会話を読み込み中…' : null)
  const menuOpen = props.menu !== null
  const [searchFocused, setSearchFocused] = useState(false)
  const [webComposerFocused, setWebComposerFocused] = useState(false)
  const [searchOrigin, setSearchOrigin] = useState<PodFocusTarget>(null)
  const messages = useMemo(() => props.transcript?.messages ?? [], [props.transcript])
  const entries = useMemo(() => podTimeline(messages, props.now), [messages, props.now])
  const replying = props.transcript?.replying === true
  const working =
    replying && !messages.some((message) => message.kind === 'text' && message.streaming)
  const { width, fontScale } = useWindowDimensions()
  const paneWidth = width - (props.sidebar?.open ? POD_LIST_PANE_WIDTH : 0)
  const compact = paneWidth < 365 * Math.max(1, fontScale)
  const headerTop = props.insets.top + 8
  const headerBottom = headerTop + POD_CHAT_HEADER_ROW

  // Every row's place in the scroll content: waiting cards are jumped back to, search hits too.
  const boxes = useRef(new Map<string, PodRowBox>())
  const scrollY = useRef(0)
  const pendingSearchJump = useRef<string | null>(null)
  const jumpToRow = useRef<(id: string) => boolean>(() => false)
  const search = usePodChatSearch(
    messages,
    useCallback((id: string | null) => {
      pendingSearchJump.current = id !== null && !jumpToRow.current(id) ? id : null
    }, [])
  )
  const closeSearch = () => {
    pendingSearchJump.current = null
    search.close()
    props.onSearchOpen(false)
    // The field goes away without a blur on some platforms.
    setSearchFocused(false)
  }
  usePodDismiss(search.open ? closeSearch : null, POD_LAYER.search)
  // What the header (and the search row under it) covers: the solid part of the top fade.
  const quickShown = !props.canCompose || props.chatCount > 1 || props.thread?.home === false
  // Home is never closed or deleted, so the menu offers it only for another chat.
  const organizable = props.thread && !props.thread.home ? props.thread : null
  const quickBottom = headerBottom + (quickShown ? POD_QUICK_HEIGHT : 0)
  const noticeTop = quickBottom + (search.open ? SEARCH_BAND : 0)
  const [noticeHeight, setNoticeHeight] = useState(0)
  const chromeBottom = noticeTop + (props.connectionNotice ? noticeHeight : 0)
  // Content under the header and its fade can't be read: a card counts as seen below this line.
  const coveredTop = chromeBottom + 10
  const { latestReply, replyAbove, above, measureAbove } = usePodWaitingJumps(
    messages,
    boxes,
    scrollY,
    coveredTop
  )

  // The dock: the waiting chip's row (when cards wait out of sight), the workers' line, the
  // composer, and the room under it. Android (edge to edge) reports the keyboard without the
  // navigation bar strip under it; iOS counts the home indicator in. The chip's row is worked out
  // here rather than measured, so the chat's padding and fade move in the same pass as the chip.
  const chipShown = (above.length > 0 || replyAbove !== null) && keyboard === 0
  // The search row's keyboard is not the composer's: the dock stays put under it.
  const keyboardLift =
    keyboard > 0 && !searchFocused
      ? keyboard + (Platform.OS === 'android' ? props.insets.bottom : 0)
      : 0
  const dockBottom = keyboardLift > 0 ? keyboardLift + 8 : props.insets.bottom + 10
  // React Native Web also blurs inputs on programmatic scrolls during search and draft resizing.
  const keyboardDismissMode = Platform.select<ScrollViewProps['keyboardDismissMode']>({
    ios: 'interactive',
    web: searchFocused || webComposerFocused ? 'none' : 'on-drag',
    default: 'on-drag'
  })
  // The chat's workers: a line over the composer while any is out, opened to a list on a tap.
  const workerDock = usePodWorkerDock(props.thread, keyboardLift + props.insets.top)
  const chipRow = chipShown ? POD_WAITING_CHIP_ROW : 0
  const dockHeight = DOCK_TOP + chipRow + workerDock.height + composerHeight + dockBottom

  // Keep the composer in view when its keyboard opens without scrolling away from card inputs.
  useEffect(() => {
    if (keyboard > 0 && composerFocused.current) {
      scroll.current?.scrollToEnd({ animated: true })
    }
  }, [keyboard])

  // A chat at its newest row stays there as rows arrive, cards grow or the dock grows taller.
  const follow = usePodChatFollow({
    scroll,
    offsetY: scrollY,
    onMoved: measureAbove,
    onJumpVisibility: setAwayFromLatest
  })
  const dockWas = useRef(dockHeight)

  const topStops = useMemo(() => podFadeStops(chromeBottom, 34), [chromeBottom])
  // The waiting chip and the workers' line have rows of their own in the dock: the canvas stays
  // solid behind them.
  const solidDock = chipShown || workerDock.shown
  const bottomStops = useMemo(
    () => podFadeStops(solidDock ? dockHeight : dockHeight - 26, DOCK_FADE),
    [solidDock, dockHeight]
  )

  const jumpTo = (id: string | undefined): boolean => {
    const box = id ? boxes.current.get(id) : undefined
    if (box) {
      follow.leave()
      scroll.current?.scrollTo({ y: podJumpOffset(box, coveredTop), animated: true })
    }
    return box !== undefined
  }
  useLayoutEffect(() => {
    jumpToRow.current = jumpTo
  })
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const metrics = {
      offsetY: contentOffset.y,
      viewportHeight: layoutMeasurement.height,
      contentHeight: contentSize.height
    }
    follow.onScroll(metrics)
  }
  return (
    <View style={styles.pane} testID="pod-chat-pane">
      <PodOverlayBackground covered={menuOpen} style={styles.content}>
        <ScrollView
          ref={scroll}
          style={styles.messages}
          contentContainerStyle={[
            styles.messagesContent,
            { paddingTop: chromeBottom + 26, paddingBottom: dockHeight + 22 }
          ]}
          onScroll={onScroll}
          scrollEventThrottle={64}
          {...follow.scrollProps}
          // A drag's and a glide's last scroll event can be dropped by the throttle: where they end
          // is taken from their own events.
          onScrollEndDrag={(event) => {
            onScroll(event)
            follow.scrollProps.onScrollEndDrag()
          }}
          onMomentumScrollEnd={(event) => {
            onScroll(event)
            follow.scrollProps.onMomentumScrollEnd()
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={keyboardDismissMode}
        >
          {!props.connectionNotice && notice ? <Text style={styles.notice}>{notice}</Text> : null}
          {props.transcript && messages.length === 0 && !replying ? (
            <View style={styles.hello} testID="pod-chat-empty">
              <PodBotGlyph glyph={props.glyph} size={64} ringColor={theme.bg} />
              <Text numberOfLines={2} style={styles.helloName}>
                {props.bot.name}
              </Text>
              <Text style={styles.helloText}>話しかけると、ここで会話が始まります</Text>
            </View>
          ) : null}
          <PodTimelineView
            entries={entries}
            handlers={{ ...props.handlers, onToggleDetail: follow.holdForDetail }}
            highlightId={search.currentId}
            onRowLayout={(id, top, height, isWaiting) => {
              boxes.current.set(id, { top, height })
              if (id === search.currentId && id === pendingSearchJump.current) {
                pendingSearchJump.current = null
                jumpTo(id)
              }
              if (isWaiting || id === latestReply) {
                measureAbove()
              }
            }}
          />
          {working ? (
            <View style={styles.workingGap}>
              <PodWorking glyph={props.glyph} />
            </View>
          ) : null}
        </ScrollView>

        <PodFade id="pod-fade-chat-top" color={theme.bg} edge="top" stops={topStops} />
        <View
          style={{ position: 'absolute', top: noticeTop, left: 0, right: 0 }}
          onLayout={(event) => setNoticeHeight(event.nativeEvent.layout.height)}
        >
          {props.connectionNotice}
        </View>
        <PodChatHeader
          compact={compact}
          top={headerTop}
          bot={props.bot}
          glyph={props.glyph}
          thread={props.thread}
          sidebar={props.sidebar}
          needsElsewhere={props.needsElsewhere}
          demo={props.demo}
          onBack={props.onBack}
          onOpenProfile={(event) => props.onOpenProfile(podPressOrigin(event))}
          menuOpen={menuOpen}
          onOpenMenu={(event) => props.onOpenMenu(podPressOrigin(event))}
        />
        {quickShown ? (
          <PodQuickThreads
            compact={compact}
            top={headerBottom}
            {...props.quick}
            current={props.thread}
            onAll={(event) => props.onOpenThreads(podPressOrigin(event))}
            onNew={props.onNewThread}
            creating={props.creatingThread}
          />
        ) : null}
        {search.open ? (
          <PodChatSearchBar
            top={quickBottom + 8}
            origin={searchOrigin}
            covered={menuOpen}
            query={search.query}
            count={search.count}
            canStep={search.canStep}
            onQuery={search.change}
            onStep={search.step}
            onClose={closeSearch}
            onFocusChange={setSearchFocused}
          />
        ) : null}

        <PodFade id="pod-fade-chat-bottom" color={theme.bg} edge="bottom" stops={bottomStops} />
        {awayFromLatest ? (
          <PodJumpLatest bottom={dockHeight + 10} onPress={follow.jumpToLatest} />
        ) : null}
        <View
          style={[styles.dock, { paddingBottom: dockBottom }]}
          onLayout={({ nativeEvent: { layout } }) => {
            if (layout.height > dockWas.current) {
              follow.followEnd(true)
            }
            dockWas.current = layout.height
          }}
        >
          {chipShown ? (
            <View style={styles.chipColumn}>
              <PodWaitingChip
                count={above.length}
                onPress={() => jumpTo(above[0])}
                onReply={replyAbove ? () => jumpTo(replyAbove) : undefined}
              />
            </View>
          ) : null}
          {workerDock.shown ? <PodWorkerBar dock={workerDock} now={props.now} /> : null}
          <View onLayout={(event) => setComposerHeight(event.nativeEvent.layout.height)}>
            <ChatComposer
              botName={props.bot.name}
              draftText={props.draftText}
              draftImages={props.draftImages}
              sending={props.sending}
              canCompose={props.canCompose}
              picker={props.picker}
              failed={props.failed}
              onFocus={() => {
                composerFocused.current = true
                setWebComposerFocused(Platform.OS === 'web')
                if (keyboard > 0) {
                  scroll.current?.scrollToEnd({ animated: true })
                }
              }}
              onBlur={() => {
                composerFocused.current = false
                setWebComposerFocused(false)
              }}
              onDraftText={props.onDraftText}
              onRemoveImage={props.onRemoveImage}
              onSend={props.onSend}
              onAttach={props.onAttach}
            />
          </View>
        </View>
      </PodOverlayBackground>
      {props.menu ? (
        <PodChatMenu
          top={headerBottom + 8}
          insets={props.insets}
          origin={props.menu.origin}
          onClose={props.onCloseMenu}
          onOpenProfile={() => props.onOpenProfile(props.menu?.origin ?? null)}
          onSearch={() => {
            setSearchOrigin(() => props.menu?.origin ?? null)
            search.openSearch()
            props.onSearchOpen(true)
          }}
          onOpenThreads={() => props.onOpenThreads(props.menu?.origin ?? null)}
          onThreadActions={
            organizable
              ? () => props.quick.onActions(organizable, props.menu?.origin ?? null)
              : undefined
          }
          pinned={props.pinned}
          onTogglePin={props.onTogglePin}
          onOpenGroup={() => props.onOpenGroup(props.menu?.origin ?? null)}
          onNewThread={props.onNewThread}
          creatingThread={props.creatingThread}
          onOpenUsage={
            props.onOpenUsage ? () => props.onOpenUsage?.(props.menu?.origin ?? null) : undefined
          }
          onRefresh={props.onRefresh}
        />
      ) : null}
    </View>
  )
}
