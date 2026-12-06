// A canvas-coloured band that fades out, drawn as a few stacked strips so it looks the same on
// Android, iOS and the web preview without a gradient or blur module. It sits under the floating
// header and composer, so messages slide out of view instead of colliding with them.
import { StyleSheet, View } from 'react-native'

const STEPS = [0.95, 0.86, 0.74, 0.6, 0.45, 0.31, 0.18, 0.08]
// The same strips bottom up, written out: Hermes (the app's engine) has no Array#toReversed.
const STEPS_UP = [0.08, 0.18, 0.31, 0.45, 0.6, 0.74, 0.86, 0.95]

export function PodFade({
  color,
  solid,
  fade,
  edge
}: {
  color: string
  /** Fully opaque part next to the edge. */
  solid: number
  /** Length of the fading part beyond it. */
  fade: number
  edge: 'top' | 'bottom'
}) {
  const strip = fade / STEPS.length
  return (
    <View
      pointerEvents="none"
      style={[styles.layer, edge === 'top' ? styles.top : styles.bottom, { height: solid + fade }]}
    >
      {edge === 'top' ? <View style={{ height: solid, backgroundColor: color }} /> : null}
      {(edge === 'top' ? STEPS : STEPS_UP).map((opacity, index) => (
        <View key={index} style={{ height: strip, backgroundColor: color, opacity }} />
      ))}
      {edge === 'bottom' ? <View style={{ height: solid, backgroundColor: color }} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 }
})
