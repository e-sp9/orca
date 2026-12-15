import { chatJa } from '../locales/pod-chat-ja'
import { memo } from 'react'
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { POD_LIGHT } from './pod-theme'

export function Wing({ color, width = 36 }: { color: string; width?: number }) {
  return (
    <Svg width={width} height={width * 0.64} viewBox="0 0 100 64">
      <Path fill={color} d="M2 51C22 -15 64 28 99 5C76 30 33 23 2 51Z" />
      <Path fill={color} opacity={0.63} d="M10 59C24 38 57 39 83 28C65 44 33 41 10 59Z" />
    </Svg>
  )
}

export function SaboLogo({ scale = 1 }: { scale?: number }) {
  const color = POD_LIGHT.bg
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={chatJa.brand}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * scale }}
    >
      <Wing width={40 * scale} color={color} />
      <Svg width={75 * scale} height={32 * scale} viewBox="0 0 75 32">
        <Path
          fill={color}
          fillRule="evenodd"
          d="M21 10H16C16 6 8 6 8 10C8 13 20 12 20 19C20 30 -1 30 0 19H5C5 24 15 24 15 20C15 16 3 18 3 11C3 1 22 0 21 10Z
 M23 15C24 7 41 7 38 17L36 27H31L31.4 25C26 30 18 27 21 21C23 16 33 19 33 15C33 12 29 12 28 15Z M32.4 19C30 20 26 19 26 22C26 25 32 24 32.4 19Z
 M43 3H48L46 12C52 6 60 12 56 22C54 28 47 30 44 25L43.6 27H38Z M45 19C44 25 51 25 52 18C53 12 46 12 45 19Z
 M58 18C60 6 78 6 75 19C73 31 55 31 58 18Z M63 18C61 26 69 25 70 19C72 12 64 12 63 18Z"
        />
      </Svg>
    </View>
  )
}

export const Sweep = memo(function Sweep() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, right: 0 }}>
      <Svg width={248} height={68} viewBox="0 0 248 68">
        {Array.from({ length: 17 }, (_, i) => (
          <Path
            key={i}
            fill="none"
            stroke="#D9DFE9"
            strokeWidth={0.85}
            opacity={0.14 + i * 0.022}
            d={`M${4 + i * 10} 72 C ${70 + i * 9} ${-14 + i * 5} ${160 + i * 3} ${68 - i * 2} 252 ${5 + i * 1.25}`}
          />
        ))}
      </Svg>
    </View>
  )
})

export function Wave({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Path
        d="M2 9v3M6 5v10M10 2v16M14 6v8M18 8v4"
        stroke={color}
        strokeLinecap="round"
        strokeWidth={2}
      />
    </Svg>
  )
}
export function Diamond({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 20 20">
      <Path
        d="M10 1L19 10L10 19L1 10Z M10 6V11M10 13V14"
        stroke={color}
        strokeWidth={1.7}
        fill="none"
      />
    </Svg>
  )
}
