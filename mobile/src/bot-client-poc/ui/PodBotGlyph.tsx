// Original geometric bot symbols: a coloured shape with one small abstract mark inside (a ring, a
// nested diamond or triangle, a plus, two level bars, a chevron, a slash, a dot, a dash). No mark is
// a pair of dots or anything else that reads as a face, so no glyph looks like a character or mascot.
import { Text, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import type { PodGlyph } from '../core/pod-chat-model'
import { podGlyphColors } from '../core/pod-glyph-contrast'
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
  badge,
  working,
  ringColor
}: {
  glyph: PodGlyph
  size: number
  /** Needs you count on the glyph's corner. */
  badge?: number
  working?: boolean
  /** The colour right behind the glyph: its badge rings cut out of it, and a glyph too close to
   *  it (black in Dark) flips to the canvas's ink. */
  ringColor: string
}) {
  const theme = usePodTheme()
  const { fill, mark } = podGlyphColors(glyph.color, ringColor)
  const badgeSize = size >= 48 ? 19 : 17
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        <Shape glyph={glyph} fill={fill} mark={mark} />
      </Svg>
      {badge !== undefined && badge > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: -3,
            right: -5,
            minWidth: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
            paddingHorizontal: 4,
            backgroundColor: theme.accent,
            borderWidth: 2,
            borderColor: ringColor,
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <BadgeText count={badge} color={theme.onAccent} />
        </View>
      ) : null}
      {working ? (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: theme.online,
            borderWidth: 2,
            borderColor: ringColor
          }}
        />
      ) : null}
    </View>
  )
}

function BadgeText({ count, color }: { count: number; color: string }) {
  return (
    <Text
      allowFontScaling={false}
      style={{ color, fontSize: 10, fontWeight: '700', lineHeight: 13, includeFontPadding: false }}
    >
      {count > 99 ? '99+' : String(count)}
    </Text>
  )
}
