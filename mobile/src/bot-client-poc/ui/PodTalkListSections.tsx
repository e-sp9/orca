import { listJa } from '../locales/pod-list-ja'
import { Diamond, Wave } from './PodVector'
// The compact list under the pinned stage: one row per bot (avatar, name, the last line said, the
// time, a dot when it waits on the person). Once the person has groups, the rows come in sections
// under a quiet heading (the group's name, how many bots, a chevron) that folds on a tap; a folded
// section keeps a small dot when a bot inside waits on the person or is working. A row can be
// dragged up onto the stage or into another section (a folded one by its heading); the section it
// would land in lights up.
import { useMemo } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import type { PodListSection } from '../core/pod-group-view'
import { PodDragItem } from './PodDragItem'
import { ChevronDownIcon } from './PodIcons'
import { ChevronRightIcon } from './PodMenuIcons'
import type { PodView } from './PodOverlay'
import { POD_ROW_RADIUS, PodBotRowFace, usePodTalkFaceStyles } from './PodTalkFaces'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import type { PodTalkDragView } from './use-pod-talk-dnd'

export function PodTalkListSections(props: {
  sections: readonly PodListSection[]
  unread: ReadonlySet<string>
  wide: boolean
  canvas: string
  selectedBotId: string | null
  now: number
  glyphOf: (bot: PodBot) => PodGlyph
  onSelectBot: (botId: string) => void
  onToggleSection: (sectionId: string, collapsed: boolean) => void
  /** The screen reader's actions, the label and the right click (podBotPress). */
  pressOf: (bot: PodBot) => object
  /** The row's press: a tap, the quick menu, a drag. */
  sensorOf: (bot: PodBot, sectionId: string) => PodDragSensorConfig
  drag: PodTalkDragView | null
  sectionRef: (sectionId: string) => (node: PodView | null) => void
  rowRef: (botId: string) => (node: PodView | null) => void
  /** Where an unpinned bot's row will show: the list opens a gap there as the drop lands. */
  incoming: { sectionId: string; beforeId: string | null } | null
}) {
  const theme = usePodTheme()
  const look = usePodTalkFaceStyles()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { drag } = props
  const dropId = drag?.target?.zone === 'list' && drag.drop ? drag.target.sectionId : null
  const draggedRow = drag?.item.kind === 'row' ? drag.item.botId : null
  /** The gap an unpinned bot's row opens before `beforeId` (null: the section's end). */
  const gapAt = (sectionId: string, beforeId: string | null) =>
    drag && props.incoming?.sectionId === sectionId && props.incoming.beforeId === beforeId ? (
      <Animated.View
        key={`gap-${beforeId ?? 'end'}`}
        testID="pod-unpin-gap"
        style={{
          height: drag.expand.interpolate({ inputRange: [0, 1], outputRange: [0, drag.rowHeight] })
        }}
      />
    ) : null
  return (
    <>
      {props.sections.map((section) => {
        const active = section.bots.some((bot) => bot.working || (bot.runningWorkerCount ?? 0) > 0)
        const lit = section.id === dropId
        const row = (bot: PodBot) => {
          const selected = bot.id === props.selectedBotId
          const folding = bot.id === draggedRow && drag ? drag : null
          return (
            <Animated.View
              key={bot.id}
              style={
                folding
                  ? {
                      height: folding.collapse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [folding.size.height, 0]
                      }),
                      overflow: 'hidden'
                    }
                  : null
              }
            >
              <PodDragItem
                sensor={props.sensorOf(bot, section.id)}
                measureRef={props.rowRef(bot.id)}
                ghost={bot.id === draggedRow ? 'faded' : null}
                radius={POD_ROW_RADIUS}
              >
                {(pressed) => (
                  <Pressable
                    testID={`pod-bot-row-${bot.id}`}
                    accessibilityRole="button"
                    {...props.pressOf(bot)}
                    onPress={() => props.onSelectBot(bot.id)}
                    style={[
                      look.styles.row,
                      pressed && look.styles.pressed,
                      selected && look.styles.selected
                    ]}
                  >
                    <PodBotRowFace
                      unread={props.unread.has(bot.id)}
                      bot={bot}
                      glyph={props.glyphOf(bot)}
                      wide={props.wide}
                      ringColor={selected || pressed ? theme.surfaceHover : props.canvas}
                      now={props.now}
                      look={look}
                    />
                  </Pressable>
                )}
              </PodDragItem>
            </Animated.View>
          )
        }
        return (
          <View
            key={section.id}
            ref={props.sectionRef(section.id)}
            testID={`pod-section-box-${section.id}`}
            style={[styles.section, lit && styles.sectionLit]}
          >
            {section.name === null ? null : (
              <Pressable
                testID={`pod-section-${section.id}`}
                accessibilityRole="button"
                aria-expanded={!section.collapsed}
                accessibilityState={{ expanded: !section.collapsed }}
                accessibilityLabel={listJa.groupLabel(
                  section.name,
                  section.bots.length,
                  section.mark === 'needs-you',
                  active
                )}
                onPress={() => props.onToggleSection(section.id, !section.collapsed)}
                style={({ pressed }) => [styles.heading, pressed && styles.headingPressed]}
              >
                <Text numberOfLines={1} style={[styles.headingName, lit && styles.headingLit]}>
                  {section.name}
                </Text>
                <Text style={styles.headingCount}>{section.bots.length}</Text>
                <View style={styles.headingSpace} />
                {section.collapsed && section.mark === 'needs-you' ? (
                  <View
                    testID={`pod-section-mark-${section.id}`}
                    style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}
                  >
                    <Diamond color={theme.accent} />
                    <Text style={{ fontSize: 12, color: theme.accent }}>{listJa.needsYou}</Text>
                  </View>
                ) : null}
                {section.collapsed && active ? <Wave color={theme.online} /> : null}
                {section.collapsed ? (
                  <ChevronRightIcon color={theme.ink3} size={15} />
                ) : (
                  <ChevronDownIcon color={theme.ink3} size={15} />
                )}
              </Pressable>
            )}
            {section.collapsed
              ? null
              : [
                  ...section.bots.flatMap((bot) => [gapAt(section.id, bot.id), row(bot)]),
                  gapAt(section.id, null)
                ]}
            {lit ? (
              <View pointerEvents="none" style={styles.outline} testID="pod-section-drop" />
            ) : null}
          </View>
        )
      })}
    </>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    section: { borderRadius: 20 },
    sectionLit: { backgroundColor: theme.surfaceSoft },
    outline: {
      ...StyleSheet.absoluteFill,
      borderRadius: 20,
      borderWidth: 1.5,
      borderColor: theme.ink3
    },
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      minHeight: POD_MIN_TAP_TARGET,
      marginHorizontal: 6,
      marginTop: 4,
      paddingHorizontal: 10,
      borderRadius: 14
    },
    headingPressed: { backgroundColor: theme.surfaceHover },
    headingName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: theme.ink2 },
    headingLit: { color: theme.ink },
    headingCount: { fontSize: 12.5, color: theme.ink3, fontVariant: ['tabular-nums'] },
    headingSpace: { flex: 1 }
  })
}
