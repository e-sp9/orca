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

/** A desktop screen: the host this phone talks to. */
export function DesktopIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={4} width={18} height={12.5} rx={2.6} {...stroke(color, 1.9)} />
      <Path d="M8.5 20.5h7M12 16.5v4" {...stroke(color, 1.9)} />
    </Svg>
  )
}

/** A window with its side panel marked: shows or hides the list beside a chat. */
export function SidebarIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={4.5} width={18} height={15} rx={3.2} {...stroke(color, 1.9)} />
      <Path d="M9.5 4.5v15" {...stroke(color, 1.9)} />
    </Svg>
  )
}

/** Three narrowing lines: narrows the list to what waits on you. */
export function FilterIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 7h15M7.5 12h9M10.5 17h3" {...stroke(color, 2.1)} />
    </Svg>
  )
}

export function StarIcon({ color, size = 12 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 3.2l2.63 5.5 6.02.8-4.4 4.2 1.1 6-5.35-2.92L6.65 19.7l1.1-6-4.4-4.2 6.02-.8z"
        fill={color}
        stroke={color}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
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

/** A pencil: the row that takes typed words. */
export function PencilIcon({ color, size = 12 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z" {...stroke(color, 2.1)} />
      <Path d="M14.5 6.5l3 3" {...stroke(color, 2.1)} />
    </Svg>
  )
}

/** A prompt in a window: a command or a tool about to run. */
export function TerminalIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={4.5} width={18} height={15} rx={3.2} {...stroke(color, 1.9)} />
      <Path d="m7.5 10 3 2.5-3 2.5M13 15h3.5" {...stroke(color, 1.9)} />
    </Svg>
  )
}

/** A globe on a small tile: a link that opens a web page. Drawn here; nothing is fetched for it. */
export function WebLinkIcon({ color, tile, size = 15 }: IconProps & { tile: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={1} y={1} width={22} height={22} rx={6.5} fill={tile} />
      <Circle cx={12} cy={12} r={6.4} {...stroke(color, 1.7)} />
      <Path
        d="M5.6 12h12.8M12 5.6c2.3 1.9 2.3 10.9 0 12.8M12 5.6c-2.3 1.9-2.3 10.9 0 12.8"
        {...stroke(color, 1.7)}
      />
    </Svg>
  )
}

/** An envelope on a small tile: a link that opens the mail app. */
export function MailLinkIcon({ color, tile, size = 15 }: IconProps & { tile: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={1} y={1} width={22} height={22} rx={6.5} fill={tile} />
      <Rect x={5.4} y={7.4} width={13.2} height={9.2} rx={1.8} {...stroke(color, 1.7)} />
      <Path d="m5.8 8.2 6.2 4.6 6.2-4.6" {...stroke(color, 1.7)} />
    </Svg>
  )
}

/** Usage and limits: a gauge's arc with its needle. */
export function GaugeIcon({ color, size = 19 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 16a8 8 0 0 1 16 0" {...stroke(color)} />
      <Path d="M12 16l3.6-4.6" {...stroke(color)} />
      <Circle cx={12} cy={16} r={1.5} fill={color} />
    </Svg>
  )
}
