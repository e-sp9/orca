// Original geometric bot symbols: a coloured shape with two small white marks. Deliberately not a
// blob character, so the open-source client carries no third-party mascot design.
import { Text, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import type { PodGlyph } from '../core/pod-chat-model'
import { podGlyphColors } from '../core/pod-glyph-contrast'
import { usePodTheme } from './pod-theme'

function Shape({ glyph, fill, mark }: { glyph: PodGlyph; fill: string; mark: string }) {
  switch (glyph.shape) {
    case 'diamond':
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
          <Circle cx={17} cy={20} r={2} fill={mark} />
          <Circle cx={23.5} cy={20} r={2} fill={mark} />
        </>
      )
    case 'squircle':
      return (
        <>
          <Rect x={4} y={4} width={32} height={32} rx={11} fill={fill} />
          <Rect x={13} y={16} width={14} height={3.2} rx={1.6} fill={mark} />
          <Circle cx={20} cy={23.5} r={2} fill={mark} />
        </>
      )
    case 'hex':
      return (
        <>
          <Path d="M20 3L34 11.2V28.8L20 37L6 28.8V11.2L20 3Z" fill={fill} />
          <Rect x={14} y={17} width={4.2} height={6} rx={2.1} fill={mark} />
          <Rect x={21.8} y={17} width={4.2} height={6} rx={2.1} fill={mark} />
        </>
      )
    case 'pill':
      return (
        <>
          <Rect x={5} y={7} width={30} height={26} rx={13} fill={fill} />
          <Circle cx={16} cy={20} r={2.2} fill={mark} />
          <Path d="M21 20h5" stroke={mark} strokeWidth={2.6} strokeLinecap="round" />
        </>
      )
    case 'arch':
      return (
        <>
          <Path
            d="M6 24C6 12.5 12 5 20 5s14 7.5 14 19v6a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5v-6Z"
            fill={fill}
          />
          <Circle cx={16} cy={19} r={2.1} fill={mark} />
          <Circle cx={24} cy={19} r={2.1} fill={mark} />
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
      return (
        <>
          <Path d="M20 5L35 31a3 3 0 0 1-2.6 4.5H7.6A3 3 0 0 1 5 31L20 5Z" fill={fill} />
          <Circle cx={17.5} cy={24} r={1.9} fill={mark} />
          <Circle cx={23} cy={24} r={1.9} fill={mark} />
        </>
      )
    case 'drop':
      return (
        <>
          <Path d="M20 4C20 4 33 17.5 33 25a13 13 0 0 1-26 0C7 17.5 20 4 20 4Z" fill={fill} />
          <Rect x={16.2} y={21} width={7.6} height={3.2} rx={1.6} fill={mark} />
        </>
      )
    case 'circle':
      return (
        <>
          <Rect x={3} y={3} width={34} height={34} rx={17} fill={fill} />
          <Circle cx={15.5} cy={18.5} r={2.2} fill={mark} />
          <Rect x={21.5} y={15.2} width={4.2} height={6.6} rx={2.1} fill={mark} />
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
