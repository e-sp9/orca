// The icons of tidying a bot's chats (closing a tab, hiding and showing again, sweeping the
// history), drawn like PodChat's other stroke icons.
import Svg, { Circle, Path, Rect } from 'react-native-svg'

type IconProps = { color: string; size?: number }

const stroke = (color: string, width = 2.1) => ({
  stroke: color,
  strokeWidth: width,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  fill: 'none'
})

/** A tab with a cross: close it from the tab bar, keeping the conversation. */
export function TabCloseIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3.5 18.5V8a2 2 0 0 1 2-2h5l2 2.5h6a2 2 0 0 1 2 2v8" {...stroke(color)} />
      <Path d="M10 12.5l4 4M14 12.5l-4 4" {...stroke(color, 1.9)} />
    </Svg>
  )
}

/** An eye struck through: hide from this phone's lists. */
export function HideIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M3 12s3.2-5.5 9-5.5c1.6 0 3 .4 4.2 1M21 12s-3.2 5.5-9 5.5c-1.6 0-3-.4-4.2-1"
        {...stroke(color)}
      />
      <Path d="M4.5 19.5l15-15" {...stroke(color)} />
    </Svg>
  )
}

/** An open eye: show a hidden chat again. */
export function ShowIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 12s3.2-5.5 9-5.5 9 5.5 9 5.5-3.2 5.5-9 5.5S3 12 3 12z" {...stroke(color)} />
      <Circle cx={12} cy={12} r={2.4} {...stroke(color)} />
    </Svg>
  )
}

/** A box with a lid: put a pile of old runs away at once. */
export function SweepIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3.5} y={5} width={17} height={4.2} rx={1.2} {...stroke(color)} />
      <Path d="M5.2 9.2v8.3a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2V9.2M10 13h4" {...stroke(color)} />
    </Svg>
  )
}
