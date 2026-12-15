// A bot's avatar: the picture the desktop set for it when there is one (on a transparent square it
// floats on the canvas as it is; on a background of its own it is a rounded tile), an emoji the
// desktop set, or else its shape in its colour (PodShapes draws the twelve). A near-white picture
// in Light, or a near-black one in Dark, sits on a soft plate so it never melts into the canvas.
// A quiet star sits on the lower corner when the person pinned the bot, a green dot while it works;
// on the pinned stage the dot widens into a small green count of the workers it has at work.
import { useMemo, useState, type ReactNode } from 'react'
import { Image, Text, View } from 'react-native'
import Svg from 'react-native-svg'
import { rejectPodPictureUri } from '../core/pod-host-pictures'
import { podPicturePlate } from '../core/pod-avatar-look'
import type { PodBotPicture, PodGlyph } from '../core/pod-chat-model'
import { podMixColor, podShapeColors } from '../core/pod-shape-colors'
import { StarIcon } from './PodIcons'
import { PodShape } from './PodShapes'
import { usePodTheme } from './pod-theme'

/** A tile's corner, as a share of its side. */
const TILE_RADIUS = 0.3
/** How much of a plate the picture on it fills. */
const ON_PLATE = { tile: 0.78, free: 0.84 }

function Picture({
  picture,
  size,
  canvas,
  fallback
}: {
  fallback: ReactNode
  picture: PodBotPicture
  size: number
  canvas: string
}) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return fallback
  }
  const plate = podPicturePlate(picture.tone, canvas)
  const side = plate ? Math.round(size * (picture.opaque ? ON_PLATE.tile : ON_PLATE.free)) : size
  return (
    <View
      testID="pod-glyph-picture"
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: picture.opaque ? size * TILE_RADIUS : size / 2,
        ...(plate ? { backgroundColor: plate } : null)
      }}
    >
      <Image
        source={{ uri: picture.uri }}
        onError={() => {
          setFailed(true)
          rejectPodPictureUri(picture.uri)
        }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
        style={{
          width: side,
          height: side,
          ...(picture.opaque ? { borderRadius: side * TILE_RADIUS } : null)
        }}
      />
    </View>
  )
}

function Emoji({
  emoji,
  color,
  size,
  canvas
}: {
  emoji: string
  color: string
  size: number
  canvas: string
}) {
  const fill = useMemo(
    () => podMixColor(canvas, podShapeColors(color, canvas).body, 0.16),
    [color, canvas]
  )
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: fill,
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      <Text
        allowFontScaling={false}
        style={{
          fontSize: Math.round(size * 0.54),
          lineHeight: Math.round(size * 0.7),
          includeFontPadding: false
        }}
      >
        {emoji}
      </Text>
    </View>
  )
}

export function PodBotGlyph({
  glyph,
  size,
  starred,
  working,
  workers = 0,
  ringColor
}: {
  glyph: PodGlyph
  size: number
  /** A quiet star on the glyph's lower corner: the person pinned this bot. */
  starred?: boolean
  working?: boolean
  /** Workers at work: drawn as a count in the working dot's place. */
  workers?: number
  /** The colour right behind the avatar: its marks ring themselves in it, a shape too close to it
   *  (black in Dark) flips to the canvas's ink, and a picture that would melt into it gets a plate. */
  ringColor: string
}) {
  const theme = usePodTheme()
  const colors = useMemo(() => podShapeColors(glyph.color, ringColor), [glyph.color, ringColor])
  const picture = glyph.picture
  const fallback = (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <PodShape shape={glyph.shape} colors={colors} canvas={ringColor} />
    </Svg>
  )
  const star = Math.round(Math.min(26, Math.max(18, size * 0.28)))
  const dot = size >= 60 ? 14 : 12
  return (
    <View style={{ width: size, height: size }}>
      {picture ? (
        <Picture
          key={picture.uri}
          picture={picture}
          size={size}
          canvas={ringColor}
          fallback={fallback}
        />
      ) : glyph.emoji ? (
        <Emoji emoji={glyph.emoji} color={glyph.color} size={size} canvas={ringColor} />
      ) : (
        fallback
      )}
      {picture && glyph.pictureBorder ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            inset: 0,
            borderColor: glyph.pictureBorder,
            borderWidth: size >= 60 ? 2 : 1,
            borderRadius: picture.opaque ? size * TILE_RADIUS : size / 2
          }}
        />
      ) : null}
      {starred ? (
        <View
          style={{
            position: 'absolute',
            right: -2,
            bottom: -2,
            width: star,
            height: star,
            borderRadius: star / 2,
            backgroundColor: theme.star,
            borderWidth: 2,
            borderColor: ringColor,
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <StarIcon color={theme.onStar} size={Math.round(star * 0.5)} />
        </View>
      ) : null}
      {workers > 0 ? (
        <View
          testID="pod-glyph-workers"
          style={{
            position: 'absolute',
            right: -4,
            ...(starred ? { top: -2 } : { bottom: -2 }),
            minWidth: dot + 6,
            height: dot + 6,
            paddingHorizontal: 3,
            borderRadius: (dot + 6) / 2,
            backgroundColor: theme.online,
            borderWidth: 2,
            borderColor: ringColor,
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <Text
            allowFontScaling={false}
            style={{
              color: theme.onOnline,
              fontSize: dot - 3,
              lineHeight: dot,
              fontWeight: '700',
              includeFontPadding: false,
              fontVariant: ['tabular-nums']
            }}
          >
            {workers > 9 ? '9+' : workers}
          </Text>
        </View>
      ) : working ? (
        // The star keeps the lower corner; a starred bot at work shows its dot on the upper one.
        <View
          style={{
            position: 'absolute',
            right: 0,
            ...(starred ? { top: 0 } : { bottom: 0 }),
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: theme.online,
            borderWidth: 2,
            borderColor: ringColor
          }}
        />
      ) : null}
    </View>
  )
}
