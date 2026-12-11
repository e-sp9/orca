// First run: a few of PodChat's shapes around the name, and the two ways to pair with the desktop: scan its
// QR code, or paste the pairing code. Both hand off to the official pairing screens. The glyphs
// keep inside the safe area, so none sits under the status bar or the system's navigation bar.
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { QrIcon } from './PodIcons'
import { POD_TWO_PANE_MIN_WIDTH, usePodTheme } from './pod-theme'

type Float = { glyph: PodGlyph; size: number; style: object }

/** On a phone: five glyphs in the corners, two running off the sides, as a calm frame for the two
 *  buttons. The lowest one stands clear of the navigation bar when the phone has one. */
function cornerFloats(bottomInset: number): Float[] {
  return [
    {
      glyph: { shape: 'capsule', color: '#22B573' },
      size: 70,
      style: { top: '8%', left: 26, transform: [{ rotate: '-10deg' }] }
    },
    {
      glyph: { shape: 'orbit', color: '#F2A100' },
      size: 66,
      style: { top: '16%', right: 34, transform: [{ rotate: '12deg' }] }
    },
    {
      glyph: { shape: 'monolith', color: '#F04452' },
      size: 78,
      style: { bottom: '21%', left: -18, transform: [{ rotate: '-8deg' }] }
    },
    {
      glyph: { shape: 'hexagon', color: '#1E88FF' },
      size: 74,
      style: { bottom: '14%', right: -16, transform: [{ rotate: '10deg' }] }
    },
    {
      glyph: { shape: 'pebble', color: '#EC4899' },
      size: 80,
      // Half off the bottom edge where nothing is drawn under the app; whole above a navigation bar.
      style: { bottom: bottomInset > 0 ? 14 : -24, alignSelf: 'center' }
    }
  ]
}

// On a wide screen (an unfolded Fold, a tablet) the glyphs ring the name instead: nine of them,
// large and small in turn, with room between each and the words in the middle.
const RING: Array<{ glyph: PodGlyph; size: number }> = [
  { glyph: { shape: 'capsule', color: '#22B573' }, size: 84 },
  { glyph: { shape: 'pebble', color: '#EC4899' }, size: 62 },
  { glyph: { shape: 'stack', color: '#B9743F' }, size: 66 },
  { glyph: { shape: 'monolith', color: '#F04452' }, size: 86 },
  { glyph: { shape: 'quatro', color: '#14B8A6' }, size: 62 },
  { glyph: { shape: 'dome', color: '#FF7A1A' }, size: 80 },
  { glyph: { shape: 'hexagon', color: '#1E88FF' }, size: 70 },
  { glyph: { shape: 'orbit', color: '#F2A100' }, size: 88 },
  { glyph: { shape: 'prism', color: '#7C5CFC' }, size: 62 }
]
const RING_LARGEST = 88

function ringFloats(width: number, height: number): Float[] {
  // The ring fills the screen's shorter side and never touches an edge.
  const rx = Math.max(0, Math.min(width * 0.39, 360, width / 2 - RING_LARGEST / 2 - 16))
  const ry = Math.max(0, Math.min(height * 0.38, 340, height / 2 - RING_LARGEST / 2 - 16))
  return RING.map((each, index) => {
    const angle = -Math.PI / 2 + (index / RING.length) * Math.PI * 2 + 0.35
    return {
      glyph: each.glyph,
      size: each.size,
      style: {
        left: width / 2 + rx * Math.cos(angle) - each.size / 2,
        top: height / 2 + ry * Math.sin(angle) - each.size / 2,
        transform: [{ rotate: `${(index % 2 === 0 ? -1 : 1) * (6 + index)}deg` }]
      }
    }
  })
}

export function PodPairingWelcome({
  onScan,
  onPaste,
  topInset,
  bottomInset = 0
}: {
  onScan: () => void
  onPaste: () => void
  topInset: number
  /** The system's navigation bar or home indicator: nothing is drawn under it. */
  bottomInset?: number
}) {
  const theme = usePodTheme()
  const { width, height } = useWindowDimensions()
  const floats =
    width >= POD_TWO_PANE_MIN_WIDTH
      ? ringFloats(width, height - topInset - bottomInset)
      : cornerFloats(bottomInset)
  return (
    <View
      style={[
        styles.view,
        { backgroundColor: theme.bg, paddingTop: topInset, paddingBottom: bottomInset }
      ]}
      testID="pod-welcome"
    >
      <View style={styles.safe}>
        {floats.map((float, index) => (
          <View
            key={index}
            testID={`pod-welcome-glyph-${index}`}
            style={[styles.float, float.style]}
            pointerEvents="none"
          >
            <PodBotGlyph glyph={float.glyph} size={float.size} ringColor={theme.bg} />
          </View>
        ))}
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          PodChat
        </Text>
        <Text style={[styles.sub, { color: theme.ink2 }]}>
          自宅のデスクトップで動く Bot たちと、{'\n'}チャットの延長で仕事を進める。
        </Text>
        <View style={styles.buttons}>
          <Pressable
            testID="pod-pair-scan"
            accessibilityRole="button"
            onPress={onScan}
            style={[styles.button, { backgroundColor: theme.pillButton }]}
          >
            <QrIcon color={theme.pillButtonText} size={17} />
            <Text style={[styles.buttonText, { color: theme.pillButtonText }]}>
              QRコードでペアリング
            </Text>
          </Pressable>
          <Pressable
            testID="pod-pair-paste"
            accessibilityRole="button"
            onPress={onPaste}
            style={[styles.button, { backgroundColor: theme.pillSecondary }]}
          >
            <Text style={[styles.buttonText, { color: theme.pillSecondaryText }]}>
              ペアリングコードを貼り付け
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  view: { flex: 1, overflow: 'hidden' },
  // The safe area: the glyphs are placed inside it, and those running off its sides are clipped
  // at the screen's own edges.
  safe: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  float: { position: 'absolute' },
  title: { fontSize: 34, fontWeight: '600', letterSpacing: -0.7, marginBottom: 10 },
  sub: { fontSize: 15.5, textAlign: 'center', lineHeight: 23, marginBottom: 30, maxWidth: 320 },
  buttons: { width: '100%', maxWidth: 320, gap: 12 },
  button: {
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  buttonText: { fontSize: 15, fontWeight: '600' }
})
