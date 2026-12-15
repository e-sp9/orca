import type { GestureResponderEvent } from 'react-native'
// The talk list: the host and ＋ (the 新規作成 sheet) as two floating circles at the top
// (PodTalkListTop), the person's section pills once there are sections (PodGroupPills), the pinned
// bots large on their stage (PodTalkListStage: only what the person pinned, and nothing when
// nothing is), every other bot in a compact list under it (PodTalkListSections), and search at the
// bottom beside the quick switch to what waits on you (PodTalkListDock). No title bar, no bottom tab bar:
// the canvas on a phone, a sidebar tone beside an open chat. Tapping search opens the search
// screen: filter chips across the top and every bot in one list. Pull down to read the list again;
// a failed read shows PodBotsFailure's card, or its slim row above a list it couldn't refresh.
// On the plain list a held bot can be dragged (usePodTalkDnd): along the stage, from the list onto
// it, off it, into another group's section or onto a group pill.
import { useMemo, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { PodBot, PodGlyph, PodHostLink } from '../core/pod-chat-model'
import type { PodReadFailure } from '../core/pod-read-recovery'
import { podNeedsYouTotal, podWorkingTotal, type PodListFilter } from '../core/pod-bot-list'
import { podGroupOf, type PodBotGroups } from '../core/pod-bot-groups'
import { podGroupPills, podListStaged, podTalkListView } from '../core/pod-group-view'
import type { PodTalkDrop } from '../core/pod-talk-dnd'
import { podUnpinPlace } from '../core/pod-talk-unpin'
import { PodConnectionNotice, PodBotsFailure, PodBotsStaleRow } from './PodBotsFailure'
import { PodFade, podFadeStops } from './PodFade'
import { PodGroupPills } from './PodGroupPills'
import { podPressOrigin, type PodFocusTarget, type PodView } from './PodOverlay'
import { PodPinShelf, PodTalkDragOverlay, podDropNote } from './PodTalkDragOverlay'
import { PodTalkListDock } from './PodTalkListDock'
import { PodTalkListSections } from './PodTalkListSections'
import { PodTalkListStage } from './PodTalkListStage'
import { PodTalkListFilters, PodTalkListTop, type PodTalkListUsage } from './PodTalkListTop'
import { podBotPress } from './pod-bot-press'
import { POD_TOUCH, usePodTheme, type PodTheme } from './pod-theme'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import { usePodSortable } from './use-pod-sortable'
import { usePodTalkDnd } from './use-pod-talk-dnd'

export type PodTalkListProps = {
  /** Beside an open chat (two panes): the list takes the sidebar's tone. */
  wide: boolean
  covered: boolean
  bottomInset: number
  bots: PodBot[]
  glyphOf: (bot: PodBot) => PodGlyph
  /** The bots the person pinned, in their order: the stage shows these and no others. */
  pinned: PodBot[]
  groups: PodBotGroups
  /** The group pill picked, or null for "すべて". */
  groupId: string | null
  selectedBotId: string | null
  filter: PodListFilter
  query: string
  searchOpen: boolean
  host: PodHostLink
  loading: boolean
  /** A pull to refresh is out. */
  refreshing: boolean
  /** The newest read failed after its repeats; `bots` are the last ones read. */
  error: PodReadFailure | null
  now: number
  onSelectBot: (botId: string) => void
  onTogglePin: (botId: string) => void
  /** A drag let go on the talk list: a pin placed or taken off, a group joined. */
  onDropBot: (drop: PodTalkDrop, shown: readonly PodBot[]) => void
  /** A group pill dragged to a new place along the pills. */
  onPlaceGroup: (groupId: string, index: number) => void
  /** A long press (or a right click) on a bot: its quick menu. */
  onBotMenu: (botId: string, origin: PodFocusTarget) => void
  onGroup: (groupId: string | null) => void
  onToggleSection: (sectionId: string, collapsed: boolean) => void
  onManageGroups: (origin: PodFocusTarget) => void
  /** The picked group is empty: pick the bots to put in it. */
  onAddToGroup: (groupId: string, origin: PodFocusTarget) => void
  onFilter: (filter: PodListFilter) => void
  onQuery: (query: string) => void
  onOpenSearch: () => void
  onCloseSearch: () => void
  /** ＋: the 新規作成 sheet. Nothing is made until a bot or a section is picked there. */
  onOpenNew: (event: GestureResponderEvent) => void
  newOpen: boolean
  onOpenHost: (event: GestureResponderEvent) => void
  /** The host's AI usage button beside the host's; null where the host tells none. */
  usage?: PodTalkListUsage | null
  onRefresh: () => void
  onRetry: () => void
}

const EMPTY_NOTICE: Record<PodListFilter, string> = {
  all: '該当する Bot はありません',
  'needs-you': '要確認の項目はありません',
  working: '実行中の Bot はありません'
}

export function PodTalkList(props: PodTalkListProps) {
  const theme = usePodTheme()
  const canvas = props.wide ? theme.sidebar : theme.bg
  const styles = useMemo(() => createStyles(theme, canvas), [theme, canvas])
  const [dockHeight, setDockHeight] = useState(POD_TOUCH + 26)
  const workingIncomplete =
    props.bots.some((bot) => bot.working === null) ||
    props.error !== null ||
    (props.loading && props.bots.length === 0)
  const needsTotal = podNeedsYouTotal(props.bots)
  const view = podTalkListView(props)
  const pills = useMemo(() => podGroupPills(props.bots, props.groups), [props.bots, props.groups])
  const pinnedIds = useMemo(() => new Set(props.pinned.map((bot) => bot.id)), [props.pinned])
  const botTargets = useRef(new Map<string, PodView>())
  const groupTarget = useRef<PodView>(null)
  const dockTarget = useRef<PodView>(null)
  const originOf = (botId: string) => () =>
    botTargets.current.get(botId) ?? groupTarget.current ?? dockTarget.current
  const staged = podListStaged(props)
  const membership = useMemo(
    () =>
      props.bots
        .map((bot) => bot.id)
        .sort()
        .map((id) => [id, props.groups.memberOf.get(id)]),
    [props.bots, props.groups.memberOf]
  )
  const context = JSON.stringify([
    props.host.hostId,
    props.host.epoch,
    props.wide,
    props.searchOpen,
    props.query,
    props.filter,
    view.groupId,
    props.covered,
    props.selectedBotId,
    props.pinned.map((bot) => bot.id),
    pills.map((pill) => [pill.id, pill.name]),
    view.sections.map((section) => [section.id, section.collapsed]),
    staged ? membership : null
  ])
  const dnd = usePodTalkDnd({
    context,
    sections: view.sections,
    enabled: staged && !props.covered,
    wide: props.wide,
    pinTotal: props.pinned.length,
    stageIds: view.stage.map((bot) => bot.id),
    dockHeight,
    onDrop: (drop) => props.onDropBot(drop, view.stage)
  })
  const { drag } = dnd
  const pillIds = useMemo(() => pills.map((pill) => pill.id), [pills])
  const sortable = usePodSortable({
    ids: pillIds,
    axis: 'x',
    context: dnd.context,
    enabled: !props.covered && !props.searchOpen && pills.length >= 2 && !dnd.locked,
    onPlace: props.onPlaceGroup,
    scroller: dnd.strip
  })
  const botPressDisabled =
    props.covered || drag?.landing === true || sortable.drag?.landing === true
  const sensorOf = (bot: PodBot, sectionId: string | null): PodDragSensorConfig => {
    const kind = sectionId === null ? 'pin' : 'row'
    const groupId = podGroupOf(props.groups, bot.id)?.id ?? null
    return {
      canDrag: staged,
      disabled: botPressDisabled || sortable.locked,
      context: dnd.context,
      onTap: () => props.onSelectBot(bot.id),
      onMenu: () => props.onBotMenu(bot.id, originOf(bot.id)),
      ...dnd.sensorFor({ kind, botId: bot.id, groupId, sectionId }, () =>
        (kind === 'pin' ? dnd.refs.tiles : dnd.refs.rows).nodes.get(bot.id)
      )
    }
  }
  const draggedBot = drag ? (props.bots.find((bot) => bot.id === drag.item.botId) ?? null) : null
  // Only a phone's scroll view would take a held finger; a mouse never scrolls by dragging.
  const scrollLocked = dnd.locked && Platform.OS !== 'web'
  const pressOf = (bot: PodBot) => ({
    disabled: botPressDisabled,
    ...podBotPress(
      bot,
      pinnedIds.has(bot.id),
      podGroupOf(props.groups, bot.id)?.name ?? null,
      {
        onMenu: (id, origin) => {
          if (!botPressDisabled) {
            props.onBotMenu(id, origin)
          }
        },
        onTogglePin: (id) => {
          if (!botPressDisabled) {
            props.onTogglePin(id)
          }
        }
      },
      originOf(bot.id)
    ),
    ref: (node: PodView | null) => {
      if (node) {
        botTargets.current.set(bot.id, node)
      } else {
        botTargets.current.delete(bot.id)
      }
    }
  })
  const needsActive = props.filter === 'needs-you'
  // With no bots to show, a failure replaces the list; over a list, a slim row says it is stale.
  const offline = props.host.state !== 'connected'
  const connection = offline ? (
    <PodConnectionNotice
      compact={props.bots.length > 0}
      host={props.host}
      failed={!!props.error}
      onRetry={props.onRetry}
      onOpenHost={props.onOpenHost}
    />
  ) : null
  const failedEmpty = props.error !== null && props.bots.length === 0
  const failedStale = props.error !== null && props.bots.length > 0
  const fadeStops = useMemo(() => podFadeStops(dockHeight - 22, 40), [dockHeight])
  const nothing =
    !offline && !props.loading && !failedEmpty && view.listed === 0 && view.stage.length === 0
  const emptyGroupId = view.emptyGroup ? view.groupId : null

  return (
    <View ref={dnd.refs.pane} style={styles.pane} testID="pod-talk-list">
      {props.searchOpen ? (
        <PodTalkListFilters
          filter={props.filter}
          needsTotal={needsTotal}
          workingTotal={podWorkingTotal(props.bots)}
          workingIncomplete={workingIncomplete}
          onFilter={props.onFilter}
        />
      ) : (
        <PodTalkListTop
          wide={props.wide}
          canvas={canvas}
          host={props.host}
          onOpenHost={props.onOpenHost}
          usage={props.usage}
          onOpenNew={props.onOpenNew}
          newOpen={props.newOpen}
        />
      )}
      {!props.searchOpen && pills.length > 0 ? (
        <PodGroupPills
          pills={pills}
          groupId={view.groupId}
          activeRef={groupTarget}
          drag={drag}
          rowRef={dnd.refs.pillsRow}
          pillRef={dnd.refs.pills.ref}
          sortable={sortable}
          context={dnd.context}
          disabled={props.covered}
          dragLocked={dnd.locked}
          onGroup={props.onGroup}
          onManage={(event) => props.onManageGroups(podPressOrigin(event))}
        />
      ) : null}

      {props.bots.length > 0 ? connection : null}
      <View ref={dnd.refs.viewport} style={styles.scroll}>
        <ScrollView
          {...dnd.list.props}
          testID="pod-talk-scroll"
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: dockHeight + 12 }}
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!scrollLocked}
          refreshControl={
            <RefreshControl
              enabled={!dnd.locked}
              refreshing={props.refreshing}
              onRefresh={props.onRefresh}
              tintColor={theme.ink3}
              colors={[theme.ink]}
              progressBackgroundColor={theme.floating}
            />
          }
        >
          {props.bots.length === 0 ? connection : null}
          {!offline && failedStale && props.error ? (
            <PodBotsStaleRow failure={props.error} onRetry={props.onRetry} />
          ) : null}

          {view.stage.length > 0 ? (
            <PodTalkListStage
              bots={view.stage}
              wide={props.wide}
              canvas={canvas}
              selectedBotId={props.selectedBotId}
              glyphOf={props.glyphOf}
              onSelectBot={props.onSelectBot}
              pressOf={pressOf}
              sensorOf={(bot) => sensorOf(bot, null)}
              drag={drag}
              stageRef={dnd.refs.stage}
              tileRef={dnd.refs.tiles.ref}
            />
          ) : null}

          {!props.searchOpen && needsActive ? (
            <Text style={styles.sectionLabel} accessibilityRole="header">
              要確認 {view.needsTotal} 件
            </Text>
          ) : null}

          {!offline && failedEmpty && props.error ? (
            <PodBotsFailure failure={props.error} onRetry={props.onRetry} />
          ) : null}
          {!offline && props.loading && props.bots.length === 0 && !failedEmpty ? (
            <Text style={styles.notice}>読み込み中…</Text>
          ) : null}
          {nothing && emptyGroupId !== null ? (
            <View style={styles.emptyGroup} testID="pod-group-empty">
              <Text style={styles.emptyText}>このセクションにはまだ Bot がありません</Text>
              <Pressable
                testID="pod-group-add"
                accessibilityRole="button"
                onPress={(event) => props.onAddToGroup(emptyGroupId, podPressOrigin(event))}
                style={styles.emptyButton}
              >
                <Text style={styles.emptyButtonText}>このセクションに Bot を追加</Text>
              </Pressable>
            </View>
          ) : null}
          {nothing && emptyGroupId === null ? (
            <Text style={styles.notice}>
              {props.filter === 'working' && workingIncomplete
                ? '実行状況を取得できなかった Bot があります'
                : EMPTY_NOTICE[props.filter]}
            </Text>
          ) : null}

          <PodTalkListSections
            sections={dnd.sections}
            wide={props.wide}
            canvas={canvas}
            selectedBotId={props.selectedBotId}
            now={props.now}
            glyphOf={props.glyphOf}
            onSelectBot={props.onSelectBot}
            onToggleSection={props.onToggleSection}
            pressOf={pressOf}
            sensorOf={sensorOf}
            drag={drag}
            sectionRef={dnd.refs.sections.ref}
            rowRef={dnd.refs.rows.ref}
            incoming={drag?.landing && drag.drop ? podUnpinPlace(props, drag.drop) : null}
          />
        </ScrollView>
        {drag?.item.kind === 'row' && staged && view.stage.length === 0 ? (
          <PodPinShelf lit={drag.target?.zone === 'stage'} />
        ) : null}
      </View>

      <PodFade
        id={props.wide ? 'pod-fade-sidebar' : 'pod-fade-list'}
        color={canvas}
        edge="bottom"
        stops={fadeStops}
      />
      <PodTalkListDock
        bottomInset={props.bottomInset}
        searchOpen={props.searchOpen}
        query={props.query}
        needsTotal={needsTotal}
        needsActive={needsActive}
        onToggleNeeds={() => props.onFilter(needsActive ? 'all' : 'needs-you')}
        onQuery={props.onQuery}
        onOpenSearch={props.onOpenSearch}
        onCloseSearch={props.onCloseSearch}
        onHeight={setDockHeight}
        fallbackRef={dockTarget}
      />
      {drag && draggedBot ? (
        <PodTalkDragOverlay
          drag={drag}
          bot={draggedBot}
          glyph={props.glyphOf(draggedBot)}
          wide={props.wide}
          now={props.now}
          stageCount={view.stage.length}
          onTileHeight={(height) => dnd.noteTile(drag.position, height)}
          note={podDropNote(
            drag,
            (groupId) => props.groups.groups.find((group) => group.id === groupId)?.name ?? null
          )}
        />
      ) : null}
    </View>
  )
}

function createStyles(theme: PodTheme, canvas: string) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: canvas },
    scroll: { flex: 1 },
    sectionLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.ink2,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 6
    },
    notice: { color: theme.ink3, fontSize: 13.5, paddingHorizontal: 20, paddingVertical: 12 },
    emptyGroup: { alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 36 },
    emptyText: { color: theme.ink3, fontSize: 14, textAlign: 'center' },
    emptyButton: {
      minHeight: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      paddingHorizontal: 20,
      paddingVertical: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    emptyButtonText: {
      color: theme.pillButtonText,
      fontSize: 14.5,
      fontWeight: '600',
      textAlign: 'center'
    }
  })
}
