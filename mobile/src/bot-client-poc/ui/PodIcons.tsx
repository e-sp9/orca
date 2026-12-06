// A handful of stroke icons drawn here, so PodChat needs no icon set beyond react-native-svg.
import Svg, { Circle, Path, Rect } from 'react-native-svg'

type IconProps = { color: string; size?: number }

const stroke = (color: string, width = 2.1) => ({
  stroke: color,
  strokeWidth: width,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  fill: 'none'
})

export function SearchIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={11} cy={11} r={7} {...stroke(color)} />
      <Path d="m20 20-3.5-3.5" {...stroke(color)} />
    </Svg>
  )
}

export function PlusIcon({ color, size = 17 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 5v14M5 12h14" {...stroke(color)} />
    </Svg>
  )
}

export function BackIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m15 18-6-6 6-6" {...stroke(color, 2.2)} />
    </Svg>
  )
}

export function MoreIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={6} cy={12} r={1.6} fill={color} />
      <Circle cx={12} cy={12} r={1.6} fill={color} />
      <Circle cx={18} cy={12} r={1.6} fill={color} />
    </Svg>
  )
}

export function MicIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={9} y={2} width={6} height={12} rx={3} {...stroke(color, 2)} />
      <Path d="M5 10a7 7 0 0 0 14 0M12 19v3" {...stroke(color, 2)} />
    </Svg>
  )
}

export function ArrowUpIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 19V5M6 11l6-6 6 6" {...stroke(color, 2.4)} />
    </Svg>
  )
}

export function CloseIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6 6 18" {...stroke(color, 2.2)} />
    </Svg>
  )
}

export function DocIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"
        {...stroke(color, 1.9)}
      />
      <Path d="M14 3v5h5M9 13h6M9 17h4" {...stroke(color, 1.9)} />
    </Svg>
  )
}

export function ImageIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={4} width={18} height={16} rx={3} {...stroke(color, 1.9)} />
      <Circle cx={9} cy={10} r={1.8} {...stroke(color, 1.9)} />
      <Path d="m21 16-5-5-8 9" {...stroke(color, 1.9)} />
    </Svg>
  )
}

export function QrIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={3} width={7} height={7} rx={1.5} {...stroke(color, 1.9)} />
      <Rect x={14} y={3} width={7} height={7} rx={1.5} {...stroke(color, 1.9)} />
      <Rect x={3} y={14} width={7} height={7} rx={1.5} {...stroke(color, 1.9)} />
      <Path d="M14 14h3v3M21 14v.01M14 21h7v-4" {...stroke(color, 1.9)} />
    </Svg>
  )
}

export function ChevronDownIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m6 9 6 6 6-6" {...stroke(color, 2.4)} />
    </Svg>
  )
}

export function CopyIcon({ color, size = 15 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={9} y={9} width={12} height={12} rx={2.5} {...stroke(color, 1.9)} />
      <Path
        d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"
        {...stroke(color, 1.9)}
      />
    </Svg>
  )
}

export function CheckIcon({ color, size = 15, width = 2.4 }: IconProps & { width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m5 12.5 4.5 4.5L19 7.5" {...stroke(color, width)} />
    </Svg>
  )
}
