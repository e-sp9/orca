// The stroke icons of the … menus, the profile's rows and the sheets, drawn here like PodIcons'.
import Svg, { Circle, Path } from 'react-native-svg'

type IconProps = { color: string; size?: number }

const stroke = (color: string, width = 1.9) => ({
  stroke: color,
  strokeWidth: width,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  fill: 'none'
})

export function HeartIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 21 4 13C-2 6 6 0 12 6 18 0 26 6 20 13Z" {...stroke(color)} />
    </Svg>
  )
}

export function SettingsIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 7h3m5 0h10M3 17h10m5 0h3" {...stroke(color)} />
      <Circle cx={8.5} cy={7} r={2.5} {...stroke(color)} />
      <Circle cx={15.5} cy={17} r={2.5} {...stroke(color)} />
    </Svg>
  )
}

/** A person in a circle: the bot's profile. */
export function ProfileIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9} {...stroke(color)} />
      <Circle cx={12} cy={10} r={3} {...stroke(color)} />
      <Path d="M6.4 18.4c1.2-2.2 3.2-3.3 5.6-3.3s4.4 1.1 5.6 3.3" {...stroke(color)} />
    </Svg>
  )
}

/** A speech bubble: a chat, and the bot's chats. */
export function ChatIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M5.5 4.5h13A2.5 2.5 0 0 1 21 7v8a2.5 2.5 0 0 1-2.5 2.5H12L7.5 21v-3.5h-2A2.5 2.5 0 0 1 3 15V7a2.5 2.5 0 0 1 2.5-2.5z"
        {...stroke(color)}
      />
    </Svg>
  )
}

/** Two arrows passing each other: switch to another chat. */
export function SwitchIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M16.5 4 20 7.5 16.5 11M20 7.5H6.5" {...stroke(color)} />
      <Path d="M7.5 13 4 16.5 7.5 20M4 16.5h13.5" {...stroke(color)} />
    </Svg>
  )
}

/** A sheet with a pencil: start a new chat. */
export function ComposeIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M11.5 4.5h-5A2.5 2.5 0 0 0 4 7v10.5A2.5 2.5 0 0 0 6.5 20H17a2.5 2.5 0 0 0 2.5-2.5v-5"
        {...stroke(color)}
      />
      <Path d="M17.6 3.9a1.8 1.8 0 0 1 2.5 2.5L12.5 14l-3.3.8.8-3.3z" {...stroke(color)} />
    </Svg>
  )
}

/** An arrow round a circle: read the lists again. */
export function RefreshIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M20 12a8 8 0 1 1-8-8c2.2 0 4.3.9 5.9 2.4L20 8.5" {...stroke(color)} />
      <Path d="M20 4v4.5h-4.5" {...stroke(color)} />
    </Svg>
  )
}

export function ChevronRightIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m9 5.5 6.5 6.5L9 18.5" {...stroke(color, 2.1)} />
    </Svg>
  )
}

export function ChevronUpIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m6 15 6-6 6 6" {...stroke(color, 2.3)} />
    </Svg>
  )
}

/** A pulse line: what the bot is doing now. */
export function PulseIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 12.5h4l2.5-6.5 4.5 12 2.5-5.5H21" {...stroke(color)} />
    </Svg>
  )
}

/** A pushpin: the bot stays at the top of the list. */
export function PinIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 3.5h6l-.8 6.2 3.3 3.3v1.5h-11V13l3.3-3.3z" {...stroke(color)} />
      <Path d="M12 14.5v6" {...stroke(color)} />
    </Svg>
  )
}

/** A disc half in shade: Light, Dark, or the system's choice. */
export function ThemeIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8.5} {...stroke(color)} />
      <Path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill={color} />
    </Svg>
  )
}

/** Two points joined by a bend: the path to the host (Direct or Relay). */
export function RouteIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={6} cy={18} r={2.3} {...stroke(color)} />
      <Circle cx={18} cy={6} r={2.3} {...stroke(color)} />
      <Path d="M6 15.7V10a4 4 0 0 1 4-4h5.7" {...stroke(color)} />
    </Svg>
  )
}

/** A house: the bot's Home Chat. */
export function HomeIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 11 12 4l8 7v7.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" {...stroke(color)} />
      <Path d="M9.5 20.5v-5.5h5v5.5" {...stroke(color)} />
    </Svg>
  )
}

/** A bolt: workers at work. */
export function WorkerIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13.2 3 5.5 13.4h5.8L10.4 21l8.1-10.6h-5.9L13.2 3z" {...stroke(color)} />
    </Svg>
  )
}
