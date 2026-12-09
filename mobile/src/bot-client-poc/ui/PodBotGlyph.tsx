// Original geometric bot symbols: a coloured shape with one small abstract mark inside (a ring, a
// nested diamond or triangle, a plus, two level bars, a chevron, a slash, a dot, a dash). No mark is
// a pair of dots or anything else that reads as a face, so no glyph looks like a character or mascot.
import { View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import type { PodGlyph } from '../core/pod-chat-model'
import { podGlyphColors } from '../core/pod-glyph-contrast'
import { StarIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

const STROKE = 2.8

function Shape({ glyph, fill, mark }: { glyph: PodGlyph; fill: string; mark: string }) {
  const line = { stroke: mark, strokeWidth: STROKE, strokeLinecap: 'round', fill: 'none' } as const
  switch (glyph.shape) {
    case 'diamond':
      // A smaller diamond nested in the large one.
      return (
        <>
          <Rect
            x={8}
            y={8}
            width={24}
            height={24}
            rx={8}
            fill={fill}
            transform="rotate(45 20 20)"
          />
          <Rect
            x={16.6}
            y={16.6}
            width={6.8}
            height={6.8}
            rx={1.6}
            fill={mark}
            transform="rotate(45 20 20)"
          />
        </>
      )
    case 'squircle':
      // A plus.
      return (
        <>
          <Rect x={4} y={4} width={32} height={32} rx={11} fill={fill} />
          <Path d="M20 14.5v11M14.5 20h11" {...line} />
        </>
      )
    case 'hex':
      // Two level bars, one above the other.
      return (
        <>
          <Path d="M20 3L34 11.2V28.8L20 37L6 28.8V11.2L20 3Z" fill={fill} />
          <Path d="M15 17h10M15 23h10" {...line} />
        </>
      )
    case 'pill':
      // A chevron pointing on.
      return (
        <>
          <Rect x={5} y={7} width={30} height={26} rx={13} fill={fill} />
          <Path d="M17.5 15.5L22 20l-4.5 4.5" {...line} strokeLinejoin="round" />
        </>
      )
    case 'arch':
      // One slash across the doorway.
      return (
        <>
          <Path
            d="M6 24C6 12.5 12 5 20 5s14 7.5 14 19v6a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5v-6Z"
            fill={fill}
          />
          <Path d="M17 27l6-10" {...line} />
        </>
      )
    case 'clover':
      return (
        <>
          <Circle cx={14} cy={14} r={8.5} fill={fill} />
          <Circle cx={26} cy={14} r={8.5} fill={fill} />
          <Circle cx={14} cy={26} r={8.5} fill={fill} />
          <Circle cx={26} cy={26} r={8.5} fill={fill} />
          <Circle cx={20} cy={20} r={3.4} fill={mark} />
        </>
      )
    case 'tri':
      // A smaller triangle nested in the large one, pointing the same way.
      return (
        <>
          <Path d="M20 5L35 31a3 3 0 0 1-2.6 4.5H7.6A3 3 0 0 1 5 31L20 5Z" fill={fill} />
          <Path d="M20 19.5l4.6 8a.9.9 0 0 1-.8 1.4h-7.6a.9.9 0 0 1-.8-1.4l4.6-8Z" fill={mark} />
        </>
      )
    case 'drop':
      return (
        <>
          <Path d="M20 4C20 4 33 17.5 33 25a13 13 0 0 1-26 0C7 17.5 20 4 20 4Z" fill={fill} />
          <Rect x={16.2} y={23.4} width={7.6} height={3.2} rx={1.6} fill={mark} />
        </>
      )
    case 'circle':
      // A ring.
      return (
        <>
          <Rect x={3} y={3} width={34} height={34} rx={17} fill={fill} />
          <Circle cx={20} cy={20} r={6.2} {...line} />
        </>
      )
  }
}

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
  /** The colour right behind the glyph: its marks ring themselves in it, and a glyph too close to
   *  it (black in Dark) flips to the canvas's ink. */
  ringColor: string
}) {
  const theme = usePodTheme()
  const { fill, mark } = podGlyphColors(glyph.color, ringColor)
  const star = Math.round(Math.min(26, Math.max(18, size * 0.28)))
  const dot = size >= 60 ? 14 : 12
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        <Shape glyph={glyph} fill={fill} mark={mark} />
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
