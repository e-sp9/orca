// What floats over the talk list during a drag: a copy of the pin or row under the finger, raised
// a little on a soft shadow, with a short note above it of what letting go would do. A row over
// the stage turns into the tile it would become; a pin over the list keeps its tile; over the
// group pills either shrinks to a chip under the finger that says where it goes, so the pills stay
// in sight. With no pin on screen, a shelf at the top of the list takes a row to pin it.
import { useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { POD_PINNED_MAX } from '../core/pod-bot-list'
import {
  POD_DRAG_OVERLAY_INSET,
  podDragNoteOffset,
  podDragOverlayX
} from '../core/pod-drag-overlay-position'
import { podStageGlyphSize } from '../core/pod-dnd-stage'
import type { PodTalkDrop } from '../core/pod-talk-dnd'
import { PodBotGlyph } from './PodBotGlyph'
import { PinIcon } from './PodMenuIcons'
import {
  POD_ROW_RADIUS,
  POD_TILE_RADIUS,
  PodBotRowFace,
  PodStageTileFace,
  usePodTalkFaceStyles
} from './PodTalkFaces'
import { POD_NATIVE_DRIVER } from './pod-dnd-measure'
import { POD_SHELF, type PodTalkDragView } from './use-pod-talk-dnd'

/** What letting go would do, in a few words; null says nothing (a pin moving along the stage). */
export function podDropNote(
  drag: PodTalkDragView,
  groupName: (groupId: string) => string | null
): string | null {
  if (drag.target?.zone === 'stage-full') {
    return `ピン留めは ${POD_PINNED_MAX} 件までです`
  }
  const drop: PodTalkDrop | null = drag.drop
  if (!drop) {
    return null
  }
  const into = (groupId: string | null) =>
    groupId === null ? '「その他」へ移動' : `「${groupName(groupId) ?? 'セクション'}」へ移動`
  switch (drop.kind) {
    case 'place-pin':
      return drag.item.kind === 'row' ? 'ピン留めする' : null
    case 'unpin':
      return drop.groupId === undefined ? 'ピン留めを外す' : `ピン留めを外して${into(drop.groupId)}`
    case 'assign':
      return into(drop.groupId)
  }
}

export function PodTalkDragOverlay(props: {
  drag: PodTalkDragView
  bot: PodBot
  glyph: PodGlyph
  wide: boolean
  now: number
  /** How many pins the stage shows, for the size of the tile a row turns into. */
  stageCount: number
  note: string | null
  /** The tile a row shows as over the stage has been laid out at this height. */
  onTileHeight: (height: number) => void
}) {
  const look = usePodTalkFaceStyles()
  const { styles, theme } = look
  const { drag, bot } = props
  const [paneWidth, setPaneWidth] = useState(0)
  const [noteSize, setNoteSize] = useState({ width: 0, height: 0 })
  const [chipWidth, setChipWidth] = useState(0)
  const { size, grab, tile } = drag
  const shadow = {
    backgroundColor: theme.floating,
    boxShadow:
      theme.mode === 'dark'
        ? '0px 14px 32px rgba(0,0,0,0.55)'
        : '0px 16px 36px rgba(0,0,0,0.18), 0px 3px 8px rgba(0,0,0,0.08)'
  }
  const asRow = drag.item.kind === 'row'
  const away = Animated.multiply(Animated.subtract(1, drag.morph), Animated.subtract(1, drag.chip))
  const onPills = drag.zone === 'pills'
  const tileScale = Animated.multiply(
    drag.pop,
    drag.morph.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] })
  )
  const tileTop = asRow ? grab.y - tile.height / 2 : 0
  const noteAt = asRow ? grab.x : size.width / 2
  const maxWidth = Math.max(0, paneWidth - 2 * POD_DRAG_OVERLAY_INSET)
  const noteX = drag.position.x.interpolate(podDragOverlayX(paneWidth, noteSize.width, noteAt))
  const chipX = drag.position.x.interpolate(podDragOverlayX(paneWidth, chipWidth, grab.x))
  const onTile = asRow && drag.zone === 'stage'
  const noteOffset = podDragNoteOffset(
    onTile ? tileTop : 0,
    onTile ? tile.height : size.height,
    noteSize.height
  )
  const noteY = Animated.add(drag.position.y, noteOffset).interpolate({
    inputRange: [POD_DRAG_OVERLAY_INSET, POD_DRAG_OVERLAY_INSET + 1],
    outputRange: [POD_DRAG_OVERLAY_INSET, POD_DRAG_OVERLAY_INSET + 1],
    extrapolateLeft: 'clamp'
  })
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      testID="pod-drag-overlay"
      onLayout={(event) => setPaneWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[
          overlayStyles.float,
          { width: size.width, height: size.height },
          { transform: drag.position.getTranslateTransform() }
        ]}
      >
        <Animated.View
          testID="pod-drag-float"
          style={{
            opacity: Animated.multiply(drag.fade, away),
            transform: [{ scale: drag.pop }]
          }}
        >
          {asRow ? (
            <View style={[styles.row, shadow, { borderRadius: POD_ROW_RADIUS }]}>
              <PodBotRowFace
                bot={bot}
                glyph={props.glyph}
                wide={props.wide}
                ringColor={theme.floating}
                now={props.now}
                look={look}
              />
            </View>
          ) : (
            <View style={[styles.tile, shadow]}>
              <PodStageTileFace
                bot={bot}
                glyph={props.glyph}
                size={podStageGlyphSize(props.stageCount, props.wide)}
                selected={false}
                ringColor={theme.floating}
                look={look}
              />
            </View>
          )}
        </Animated.View>
        {asRow ? (
          <Animated.View
            testID="pod-drag-tile"
            style={[
              overlayStyles.tile,
              { left: grab.x - tile.width / 2, top: tileTop, width: tile.width },
              {
                opacity: Animated.multiply(drag.fade, drag.morph),
                transform: [{ scale: tileScale }]
              }
            ]}
          >
            <View
              style={[styles.tile, shadow, { borderRadius: POD_TILE_RADIUS }]}
              onLayout={(event) => props.onTileHeight(event.nativeEvent.layout.height)}
            >
              <PodStageTileFace
                bot={bot}
                glyph={props.glyph}
                size={podStageGlyphSize(Math.min(POD_PINNED_MAX, props.stageCount + 1), props.wide)}
                selected={false}
                ringColor={theme.floating}
                look={look}
              />
            </View>
          </Animated.View>
        ) : null}
      </Animated.View>
      <Animated.View
        style={[
          overlayStyles.float,
          {
            width: maxWidth,
            transform: [
              { translateX: chipX },
              { translateY: Animated.add(drag.position.y, grab.y + 30) }
            ]
          }
        ]}
      >
        <Animated.View
          testID="pod-drag-chip"
          onLayout={(event) => setChipWidth(event.nativeEvent.layout.width)}
          style={[
            overlayStyles.chip,
            shadow,
            {
              opacity: chipWidth > 0 ? Animated.multiply(drag.fade, drag.chip) : 0,
              transform: [
                { scale: drag.chip.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }
              ]
            }
          ]}
        >
          <PodBotGlyph glyph={props.glyph} size={26} ringColor={theme.floating} />
          <Text style={[overlayStyles.chipText, { color: theme.ink }]}>
            {props.note ?? bot.name}
          </Text>
        </Animated.View>
      </Animated.View>
      {props.note && !drag.landing && !onPills ? (
        <Animated.View
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout
            setNoteSize({ width, height })
          }}
          style={[
            overlayStyles.note,
            { backgroundColor: theme.pillButton, maxWidth, opacity: noteSize.width > 0 ? 1 : 0 },
            { transform: [{ translateX: noteX }, { translateY: noteY }] }
          ]}
        >
          <Text
            testID="pod-drag-note"
            numberOfLines={1}
            style={[overlayStyles.noteText, { color: theme.pillButtonText }]}
          >
            {props.note}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  )
}

/** The shelf at the top of the list a row is dropped on to pin it when no pin is on screen. */
export function PodPinShelf(props: { lit: boolean }) {
  const { theme } = usePodTalkFaceStyles()
  const appear = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.spring(appear, {
      toValue: 1,
      stiffness: 380,
      damping: 30,
      mass: 0.8,
      useNativeDriver: POD_NATIVE_DRIVER
    })
    animation.start()
    return () => animation.stop()
  }, [appear])
  return (
    <Animated.View
      pointerEvents="none"
      testID="pod-pin-shelf"
      style={[
        overlayStyles.shelf,
        {
          left: POD_SHELF.inset,
          right: POD_SHELF.inset,
          top: POD_SHELF.top,
          height: POD_SHELF.height,
          backgroundColor: props.lit ? theme.surfaceHover : theme.floating,
          borderColor: props.lit ? theme.ink2 : theme.ink3,
          borderStyle: props.lit ? 'solid' : 'dashed',
          opacity: appear,
          transform: [
            { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) }
          ]
        }
      ]}
    >
      <PinIcon color={props.lit ? theme.ink : theme.ink2} size={18} />
      <Text style={[overlayStyles.shelfText, { color: props.lit ? theme.ink : theme.ink2 }]}>
        ここにドロップしてピン留め
      </Text>
    </Animated.View>
  )
}

const overlayStyles = StyleSheet.create({
  float: { position: 'absolute', left: 0, top: 0 },
  tile: { position: 'absolute' },
  note: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 7,
    maxWidth: 300
  },
  noteText: { fontSize: 13, fontWeight: '600' },
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
    borderRadius: 22,
    paddingLeft: 6,
    paddingRight: 14,
    paddingVertical: 6
  },
  chipText: { flexShrink: 1, fontSize: 14, fontWeight: '600' },
  shelf: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 22,
    borderWidth: 1.5,
    zIndex: 30
  },
  shelfText: { fontSize: 14, fontWeight: '600' }
})
