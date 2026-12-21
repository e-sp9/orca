// The group pills under the list's top buttons, once the person has made a group: "すべて", one
// pill per group (a small dot when a bot inside waits on the person, or is working), and a quiet
// chip at the end that opens the groups for editing. One row that scrolls sideways. With two
// groups or more a pill can be dragged along the row to change the order; a bot dragged over a
// pill lights it up, and letting go there puts the bot in that group.
import { sectionsJa } from '../locales/pod-sections-ja'
import { useLayoutEffect, useMemo, type Ref, type RefObject } from 'react'
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { PodGroupPill } from '../core/pod-group-view'
import { PodDragItem } from './PodDragItem'
import type { PodView } from './PodOverlay'
import { PencilIcon } from './PodIcons'
import { podMeasure } from './pod-dnd-measure'
import { podPillRevealOffset } from '../core/pod-group-view'
import { usePodTheme, type PodTheme } from './pod-theme'
import type { usePodSortable } from './use-pod-sortable'
import type { PodTalkDragView } from './use-pod-talk-dnd'

const PILL = 36

export function PodGroupPills(props: {
  pills: readonly PodGroupPill[]
  /** The pill picked, or null for "すべて". */
  groupId: string | null
  activeRef: RefObject<PodView | null>
  /** A bot being dragged on the talk list: the pill it would land on lights up. */
  drag: PodTalkDragView | null
  /** The row of pills, and each group's pill, for that drag to measure. */
  rowRef: Ref<PodView>
  pillRef: (groupId: string) => (node: PodView | null) => void
  sortable: ReturnType<typeof usePodSortable>
  context: string
  disabled: boolean
  dragLocked: boolean
  onGroup: (groupId: string | null) => void
  onManage: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { sortable, activeRef, groupId } = props
  const sorting = sortable.drag
  const disabled = props.disabled || sorting?.landing === true || props.drag?.landing === true
  const target = props.drag?.target
  const dropId = target?.zone === 'pill' && props.drag?.drop ? target.groupId : null
  const label = (pill: { name: string; count: number | null; mark: PodGroupPill['mark'] }) => {
    const state =
      pill.mark === 'needs-you' ? ' Needs you あり' : pill.mark === 'working' ? ' 実行中あり' : ''
    return pill.count === null ? pill.name : `${pill.name}（${pill.count} 件${state}）`
  }
  const face = (pill: { name: string; mark: PodGroupPill['mark'] }, active: boolean) => (
    <>
      {pill.mark ? (
        <View
          style={[
            styles.dot,
            { backgroundColor: pill.mark === 'needs-you' ? theme.accent : theme.online }
          ]}
        />
      ) : null}
      <Text numberOfLines={1} style={[styles.text, active && styles.textActive]}>
        {pill.name}
      </Text>
    </>
  )
  const allActive = groupId === null
  const { scroller } = sortable
  const dragging = sortable.locked || props.dragLocked
  useLayoutEffect(() => {
    if (dragging) {
      return
    }
    const controller = new AbortController()
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        void Promise.all([
          podMeasure(activeRef.current, controller.signal),
          podMeasure(scroller.node.current, controller.signal)
        ]).then(([pill, viewport]) => {
          if (controller.signal.aborted || !pill || !viewport) {
            return
          }
          const { offset } = scroller.state
          const next = podPillRevealOffset(pill, viewport, offset, scroller.max())
          if (next !== offset) {
            scroller.scrollTo(next)
          }
        })
      })
    }
    const unsubscribe = scroller.subscribeBounds(schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      controller.abort()
      unsubscribe()
    }
  }, [activeRef, dragging, groupId, scroller])
  return (
    <View ref={props.rowRef} style={styles.strip}>
      <ScrollView
        {...sortable.scroller.props}
        horizontal
        testID="pod-group-pills"
        style={styles.scroll}
        contentContainerStyle={styles.row}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!sortable.locked}
      >
        <Pressable
          ref={allActive ? props.activeRef : undefined}
          testID="pod-group-pill-all"
          disabled={disabled}
          accessibilityRole="button"
          accessibilityState={Platform.OS === 'web' ? undefined : { selected: allActive }}
          aria-pressed={Platform.OS === 'web' ? allActive : undefined}
          accessibilityLabel={sectionsJa.all}
          hitSlop={6}
          onPress={() => props.onGroup(null)}
          style={[styles.pill, allActive && styles.pillActive]}
        >
          {face({ name: 'すべて', mark: null }, allActive)}
        </Pressable>
        {props.pills.map((pill) => {
          const active = pill.id === props.groupId
          const lit = pill.id === dropId
          return (
            <PodDragItem
              key={pill.id}
              inPlace
              active={sorting?.id === pill.id}
              radius={PILL / 2}
              measureRef={sortable.itemRef(pill.id)}
              slide={
                sorting
                  ? sorting.id === pill.id
                    ? sorting.move
                    : sorting.slides.get(pill.id)
                  : undefined
              }
              sensor={{
                canDrag: props.pills.length >= 2,
                // A disabled HTML button would swallow the other drag’s mouseup.
                disabled: disabled || props.dragLocked,
                context: props.context,
                onTap: () => props.onGroup(pill.id),
                // A held pill let go without a drag picks it, as a tap does.
                onMenu: () => props.onGroup(pill.id),
                ...sortable.sensorFor(pill.id)
              }}
            >
              {(pressed) => (
                <View ref={props.pillRef(pill.id)} collapsable={false}>
                  <Pressable
                    ref={active ? props.activeRef : undefined}
                    testID={`pod-group-pill-${pill.id}`}
                    accessibilityRole="button"
                    disabled={disabled}
                    accessibilityState={Platform.OS === 'web' ? undefined : { selected: active }}
                    aria-pressed={Platform.OS === 'web' ? active : undefined}
                    accessibilityLabel={label(pill)}
                    hitSlop={6}
                    onPress={() => props.onGroup(pill.id)}
                    style={[
                      styles.pill,
                      active && styles.pillActive,
                      pressed && !active && styles.pillPressed,
                      lit && styles.pillLit
                    ]}
                  >
                    {face(pill, active)}
                  </Pressable>
                </View>
              )}
            </PodDragItem>
          )
        })}
        <Pressable
          testID="pod-group-manage"
          accessibilityRole="button"
          accessibilityLabel={sectionsJa.organize}
          hitSlop={6}
          onPress={props.onManage}
          style={[styles.pill, styles.manage]}
        >
          <PencilIcon color={theme.ink2} size={13} />
          <Text style={styles.manageText}>{sectionsJa.edit}</Text>
        </Pressable>
      </ScrollView>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    strip: { flexShrink: 0 },
    scroll: { flexGrow: 0, flexShrink: 0 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 6
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: PILL,
      maxWidth: 190,
      borderRadius: 9,
      paddingHorizontal: 14,
      paddingVertical: 6,
      backgroundColor: theme.surfaceSoft
    },
    pillActive: { backgroundColor: theme.accentSoft },
    pillPressed: { backgroundColor: theme.borderStrong },
    // A bot held over this pill: a ring the width of the pill's own edge, so nothing moves.
    pillLit: { outlineWidth: 2, outlineStyle: 'solid', outlineColor: theme.ink, outlineOffset: 2 },
    text: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: theme.ink },
    textActive: { color: theme.accent },
    dot: { width: 7, height: 7, borderRadius: 3.5, flexShrink: 0 },
    manage: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12
    },
    manageText: { fontSize: 13.5, color: theme.ink2 }
  })
}
