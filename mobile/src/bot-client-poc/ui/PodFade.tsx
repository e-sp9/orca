// A canvas-coloured band that fades out, drawn as one smooth SVG gradient so it looks the same on
// Android, iOS and the web preview without a gradient or blur module. It sits under the floating
// header and composer, so words, cards and bubbles dim away as they slide under them instead of
// being cut off at a line. The band is drawn at its measured width: a percentage width is not
// redrawn when the pane widens (a sidebar hidden, a Fold opened), which would leave part of the
// pane without its fade.
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

/** How opaque the band is `at` this many points in from its edge. */
export type PodFadeStop = { at: number; opacity: number }

/**
 * Stops for a band that is solid for `solid` points from its edge, then eases out over `fade`:
 * quick at first, slow at the end, so nothing shows a hard line where the band stops.
 */
export function podFadeStops(solid: number, fade: number): PodFadeStop[] {
  const base = Math.max(0, solid)
  const length = Math.max(1, fade)
  return [
    { at: 0, opacity: 1 },
    { at: base, opacity: 1 },
    { at: base + length * 0.2, opacity: 0.86 },
    { at: base + length * 0.42, opacity: 0.58 },
    { at: base + length * 0.64, opacity: 0.3 },
    { at: base + length * 0.84, opacity: 0.1 },
    { at: base + length, opacity: 0 }
  ]
}

export function podHeaderFadeStops(
  topInset: number,
  chromeBottom: number,
  row: number
): PodFadeStop[] {
  const fade = 34
  return [
    { at: 0, opacity: 1 },
    { at: topInset + 4, opacity: 1 },
    { at: chromeBottom - row / 2, opacity: 0.94 },
    { at: chromeBottom, opacity: 0.74 },
    { at: chromeBottom + fade * 0.36, opacity: 0.36 },
    { at: chromeBottom + fade * 0.7, opacity: 0.1 },
    { at: chromeBottom + fade, opacity: 0 }
  ]
}

export function PodFade({
  id,
  color,
  stops,
  edge
}: {
  /** Names the gradient: unique among the fades on screen. */
  id: string
  color: string
  /** From the edge inward, rising; the last one sets the band's height. */
  stops: readonly PodFadeStop[]
  edge: 'top' | 'bottom'
}) {
  const height = Math.max(1, Math.ceil(stops[stops.length - 1]?.at ?? 1))
  const top = edge === 'top'
  const [width, setWidth] = useState(0)
  return (
    <View
      pointerEvents="none"
      style={[styles.layer, top ? styles.top : styles.bottom, { height }]}
      onLayout={(event) => setWidth(Math.ceil(event.nativeEvent.layout.width))}
    >
      {width > 0 ? (
        <FadeBand id={id} color={color} stops={stops} top={top} width={width} height={height} />
      ) : null}
    </View>
  )
}

function FadeBand({
  id,
  color,
  stops,
  top,
  width,
  height
}: {
  id: string
  color: string
  stops: readonly PodFadeStop[]
  top: boolean
  width: number
  height: number
}) {
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1={top ? '0' : '1'} x2="0" y2={top ? '1' : '0'}>
          {stops.map((stop) => (
            <Stop
              key={stop.at}
              offset={Math.min(1, Math.max(0, stop.at / height))}
              stopColor={color}
              stopOpacity={stop.opacity}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  )
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 }
})
