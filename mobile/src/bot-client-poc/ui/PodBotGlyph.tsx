// A bot's avatar: its Pod Pal in its colour (PodPalShapes draws the twelve), with a quiet star on
// the lower corner when the person pinned the bot and a green dot while it works.
import { useMemo } from 'react'
import { View } from 'react-native'
import Svg from 'react-native-svg'
import type { PodGlyph } from '../core/pod-chat-model'
import { podPalColors } from '../core/pod-pal-colors'
import { StarIcon } from './PodIcons'
import { PodPalShape } from './PodPalShapes'
import { usePodTheme } from './pod-theme'

export function PodBotGlyph({
  glyph,
  size,
  starred,
  working,
  ringColor
}: {
  glyph: PodGlyph
  size: number
  /** A quiet star on the glyph's lower corner: the person pinned this bot. */
  starred?: boolean
  working?: boolean
  /** The colour right behind the avatar: its marks ring themselves in it, and a body too close to
   *  it (black in Dark) flips to the canvas's ink. */
  ringColor: string
}) {
  const theme = usePodTheme()
  const colors = useMemo(() => podPalColors(glyph.color, ringColor), [glyph.color, ringColor])
  const star = Math.round(Math.min(26, Math.max(18, size * 0.28)))
  const dot = size >= 60 ? 14 : 12
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <PodPalShape motif={glyph.motif} colors={colors} />
      </Svg>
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
      {working ? (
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
