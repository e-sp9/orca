// The pinned stage at the top of the talk list: the bots the person pinned, large, and no others.
// One stands alone in the middle, two share a row, three fill it, and from four on they wrap three
// to a row. Each wears its star; a green dot says it is working and a small orange one that it
// waits on the person. A pin can be dragged: the others slide aside on the grid to make room, a
// row from the list opens a seat where it would land, and a full stage says so instead.
import type { Ref } from 'react'
import { Animated, Pressable, StyleSheet, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import {
  POD_STAGE_PAD_BOTTOM,
  POD_STAGE_PAD_TOP,
  POD_STAGE_PAD_X,
  POD_STAGE_ROW_GAP,
  podStageColumn,
  podStageGlyphSize
} from '../core/pod-dnd-stage'
import { PodDragItem, type PodDragGhost } from './PodDragItem'
import type { PodView } from './PodOverlay'
import { POD_TILE_RADIUS, PodStageTileFace, usePodTalkFaceStyles } from './PodTalkFaces'
import type { PodDragSensorConfig } from './use-pod-drag-sensor'
import type { PodTalkDragView } from './use-pod-talk-dnd'

export { podStageGlyphSize }

function ghostOf(drag: PodTalkDragView | null, botId: string): PodDragGhost {
  if (drag?.item.kind !== 'pin' || drag.item.botId !== botId) {
    return null
  }
  return drag.zone === 'stage' ? 'seat' : 'hidden'
}

export function PodTalkListStage(props: {
  bots: readonly PodBot[]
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
  const count = props.bots.length
  const size = podStageGlyphSize(count, props.wide)
  const column = podStageColumn(count)
  const columnStyle = { width: `${column.share * 100}%` as const, maxWidth: column.max }
  const { drag } = props
  const seat = drag?.item.kind === 'row' && drag.target?.zone === 'stage' ? drag.slot : null
  return (
    <>
      <View ref={props.stageRef} style={stageStyles.stage} testID="pod-pinned-stage">
        {props.bots.map((bot) => {
          const selected = bot.id === props.selectedBotId
          return (
            <PodDragItem
              key={bot.id}
              style={columnStyle}
              sensor={props.sensorOf(bot)}
              measureRef={props.tileRef(bot.id)}
              slide={drag?.slides.get(bot.id)}
              ghost={ghostOf(drag, bot.id)}
              radius={POD_TILE_RADIUS}
            >
              {(pressed) => (
                <Pressable
                  testID={`pod-pinned-${bot.id}`}
                  accessibilityRole="button"
                  {...props.pressOf(bot)}
                  onPress={() => props.onSelectBot(bot.id)}
                  style={[styles.tile, (selected || pressed) && styles.selected]}
                >
                  <PodStageTileFace
                    bot={bot}
                    glyph={props.glyphOf(bot)}
                    size={size}
                    selected={selected}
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
  stage: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    rowGap: POD_STAGE_ROW_GAP,
    paddingHorizontal: POD_STAGE_PAD_X,
    paddingTop: POD_STAGE_PAD_TOP,
    paddingBottom: POD_STAGE_PAD_BOTTOM
  },
  seat: {
    position: 'absolute',
    borderRadius: POD_TILE_RADIUS,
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
