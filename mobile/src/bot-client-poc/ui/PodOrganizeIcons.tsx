// The icons of pinning, grouping and a bot's look, drawn here like PodChat's other stroke icons.
import Svg, { Circle, Path, Rect } from 'react-native-svg'

type IconProps = { color: string; size?: number }

const stroke = (color: string, width = 2.1) => ({
  stroke: color,
  strokeWidth: width,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  fill: 'none'
})

/** A folder: the person's groups. */
export function GroupsIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2.2 2.4h7.2a2 2 0 0 1 2 2v6.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"
        {...stroke(color)}
      />
    </Svg>
  )
}

/** A circle over a rounded square: the bot's look (its picture or shape, and its colour). */
export function AvatarIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={10} y={10} width={10} height={10} rx={2.6} {...stroke(color)} />
      <Circle cx={9} cy={9} r={5} {...stroke(color)} />
    </Svg>
  )
}

/** An arrow to the left: one place earlier on the stage. */
export function MoveEarlierIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M19 12H5M11 6l-6 6 6 6" {...stroke(color)} />
    </Svg>
  )
}

/** An arrow to the right: one place later on the stage. */
export function MoveLaterIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 12h14M13 6l6 6-6 6" {...stroke(color)} />
    </Svg>
  )
}

export function ArrowDownIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 5v14M6 13l6 6 6-6" {...stroke(color)} />
    </Svg>
  )
}

export function ArrowUpSmallIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 19V5M6 11l6-6 6 6" {...stroke(color)} />
    </Svg>
  )
}

export function TrashIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2h9.4L17.5 7" {...stroke(color)} />
      <Path d="M10.2 10.8v5M13.8 10.8v5" {...stroke(color, 1.8)} />
    </Svg>
  )
}

/** Three short lines: a grip to drag a row by. */
export function GripIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 8h14M5 12h14M5 16h14" {...stroke(color, 2)} />
    </Svg>
  )
}

/** A heading over two rows, with a small ＋: a new section of the list. */
export function SectionAddIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 5.5h10" {...stroke(color, 2.6)} />
      <Path d="M4 11h7M4 16.5h5" {...stroke(color, 2)} />
      <Path d="M17.5 12.5v8M13.5 16.5h8" {...stroke(color, 2.1)} />
    </Svg>
  )
}

/** Four small tiles: every bot. */
export function AllBotsIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={4.5} y={4.5} width={6} height={6} rx={2} {...stroke(color, 1.9)} />
      <Rect x={13.5} y={4.5} width={6} height={6} rx={2} {...stroke(color, 1.9)} />
      <Rect x={4.5} y={13.5} width={6} height={6} rx={2} {...stroke(color, 1.9)} />
      <Rect x={13.5} y={13.5} width={6} height={6} rx={2} {...stroke(color, 1.9)} />
    </Svg>
  )
}
