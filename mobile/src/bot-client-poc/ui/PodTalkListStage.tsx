import { listJa } from '../locales/pod-list-ja'
import type { Ref } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { POD_STAGE_PAD_TOP } from '../core/pod-dnd-stage'
import { PodDragItem, type PodDragGhost } from './PodDragItem'
import type { PodView } from './PodOverlay'
import { POD_ROW_RADIUS, PodBotRowFace, usePodTalkFaceStyles } from './PodTalkFaces'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import type { PodTalkDragView } from './use-pod-talk-dnd'

function ghostOf(drag: PodTalkDragView | null, botId: string): PodDragGhost {
  if (drag?.item.kind !== 'pin' || drag.item.botId !== botId) {
    return null
  }
  return drag.zone === 'stage' ? 'seat' : 'hidden'
}

export function PodTalkListStage(props: {
  bots: readonly PodBot[]
  now: number
  unread: ReadonlySet<string>
  wide: boolean
  canvas: string
  selectedBotId: string | null
  glyphOf: (bot: PodBot) => PodGlyph
  onSelectBot: (botId: string) => void
  /** The screen reader's actions, the label and the right click (podBotPress). */
  pressOf: (bot: PodBot) => object
  /** The tile's press: a tap, the quick menu, a drag. */
  sensorOf: (bot: PodBot) => PodDragSensorConfig
  drag: PodTalkDragView | null
  stageRef: Ref<PodView>
  tileRef: (botId: string) => (node: PodView | null) => void
}) {
  const look = usePodTalkFaceStyles()
  const { styles, theme } = look
  const { drag } = props
  const seat = drag?.item.kind === 'row' && drag.target?.zone === 'stage' ? drag.slot : null
  return (
    <>
      <View ref={props.stageRef} style={stageStyles.stage} testID="pod-pinned-stage">
        <Text accessibilityRole="header" style={[stageStyles.heading, { color: theme.ink2 }]}>
          {listJa.pinned} {props.bots.length}
        </Text>
        {props.bots.map((bot) => {
          const selected = bot.id === props.selectedBotId
          return (
            <PodDragItem
              key={bot.id}
              sensor={props.sensorOf(bot)}
              measureRef={props.tileRef(bot.id)}
              slide={drag?.slides.get(bot.id)}
              ghost={ghostOf(drag, bot.id)}
              radius={POD_ROW_RADIUS}
            >
              {(pressed) => (
                <Pressable
                  testID={`pod-pinned-${bot.id}`}
                  accessibilityRole="button"
                  {...props.pressOf(bot)}
                  onPress={() => props.onSelectBot(bot.id)}
                  style={[styles.row, pressed && styles.pressed, selected && styles.selected]}
                >
                  <PodBotRowFace
                    unread={props.unread.has(bot.id)}
                    bot={bot}
                    glyph={props.glyphOf(bot)}
                    wide={props.wide}
                    now={props.now}
                    ringColor={selected || pressed ? theme.surfaceHover : props.canvas}
                    look={look}
                  />
                </Pressable>
              )}
            </PodDragItem>
          )
        })}
        {seat ? (
          <View
            pointerEvents="none"
            testID="pod-stage-seat"
            style={[
              stageStyles.seat,
              { left: seat.x + 2, top: seat.y, width: seat.width - 4, height: seat.height },
              { borderColor: theme.ink3, backgroundColor: theme.surfaceSoft }
            ]}
          />
        ) : null}
        {drag?.target?.zone === 'stage-full' ? (
          <View
            pointerEvents="none"
            testID="pod-stage-full"
            style={[stageStyles.full, { borderColor: theme.accent }]}
          />
        ) : null}
      </View>
      {drag ? (
        // Room for a row the drag adds to the stage (or, negative, the row it empties), so the
        // pins sliding into it never cover the list; the list moves to make room, then stays.
        <Animated.View
          testID="pod-stage-growth"
          style={{
            height: drag.growth.interpolate({
              inputRange: [0, 4000],
              outputRange: [0, 4000],
              extrapolateLeft: 'clamp'
            }),
            marginBottom: drag.growth.interpolate({
              inputRange: [-4000, 0],
              outputRange: [-4000, 0],
              extrapolateRight: 'clamp'
            })
          }}
        />
      ) : null}
    </>
  )
}

const stageStyles = StyleSheet.create({
  stage: { width: '100%' },
  heading: {
    minHeight: POD_STAGE_PAD_TOP,
    lineHeight: POD_STAGE_PAD_TOP,
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 16
  },
  seat: {
    position: 'absolute',
    borderRadius: POD_ROW_RADIUS,
    borderWidth: 1.5,
    borderStyle: 'dashed'
  },
  full: {
    ...StyleSheet.absoluteFill,
    margin: 4,
    borderRadius: 26,
    borderWidth: 1.5,
    borderStyle: 'dashed'
  }
})
