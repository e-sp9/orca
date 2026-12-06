// First run: vivid bot glyphs around the name, and the two ways to pair with the desktop: scan its
// QR code, or paste the pairing code. Both hand off to the official pairing screens.
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { QrIcon } from './PodIcons'
import { POD_TWO_PANE_MIN_WIDTH, usePodTheme } from './pod-theme'

// Vivid glyphs around the name, some running off the edges, as a calm frame for the two buttons.
const FLOATS: Array<{ glyph: PodGlyph; size: number; style: object }> = [
  {
    glyph: { shape: 'clover', color: '#16a34a' },
    size: 70,
    style: { top: '9%', left: 26, transform: [{ rotate: '-10deg' }] }
  },
  {
    glyph: { shape: 'diamond', color: '#f59e0b' },
    size: 66,
    style: { top: '17%', right: 34, transform: [{ rotate: '12deg' }] }
  },
  {
    glyph: { shape: 'hex', color: '#e11d48' },
    size: 78,
    style: { bottom: '20%', left: -18, transform: [{ rotate: '-8deg' }] }
  },
  {
    glyph: { shape: 'arch', color: '#1f7aec' },
    size: 74,
    style: { bottom: '13%', right: -16, transform: [{ rotate: '10deg' }] }
  },
  {
    glyph: { shape: 'squircle', color: '#db2777' },
    size: 80,
    style: { bottom: -24, alignSelf: 'center' }
  }
]

// On a wide screen (an unfolded Fold, a tablet) the glyphs ring the name instead.
const RING: Array<{ glyph: PodGlyph; size: number }> = [
  { glyph: { shape: 'clover', color: '#16a34a' }, size: 62 },
  { glyph: { shape: 'drop', color: '#db2777' }, size: 48 },
  { glyph: { shape: 'circle', color: '#8b5e34' }, size: 50 },
  { glyph: { shape: 'pill', color: '#e11d48' }, size: 62 },
  { glyph: { shape: 'diamond', color: '#0d9488' }, size: 48 },
  { glyph: { shape: 'hex', color: '#ea580c' }, size: 60 },
  { glyph: { shape: 'squircle', color: '#1f7aec' }, size: 54 },
  { glyph: { shape: 'arch', color: '#f59e0b' }, size: 64 },
  { glyph: { shape: 'tri', color: '#7c3aed' }, size: 48 }
]

function ringFloats(width: number, height: number) {
  const rx = Math.min(width * 0.36, 330)
  const ry = Math.min(height * 0.36, 300)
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
  topInset
}: {
  onScan: () => void
  onPaste: () => void
  topInset: number
}) {
  const theme = usePodTheme()
  const { width, height } = useWindowDimensions()
  const floats = width >= POD_TWO_PANE_MIN_WIDTH ? ringFloats(width, height) : FLOATS
  return (
    <View
      style={[styles.view, { backgroundColor: theme.bg, paddingTop: topInset }]}
      testID="pod-welcome"
    >
      {floats.map((float, index) => (
        <View key={index} style={[styles.float, float.style]} pointerEvents="none">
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
      <Text style={[styles.note, { color: theme.ink3 }]}>
        非公式の OSS クライアント（仮名）· E2EE · Direct / Relay
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  view: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    overflow: 'hidden'
  },
  float: { position: 'absolute' },
  title: { fontSize: 34, fontWeight: '700', letterSpacing: -0.9, marginBottom: 10 },
  sub: { fontSize: 15.5, textAlign: 'center', lineHeight: 23, marginBottom: 32, maxWidth: 320 },
  buttons: { width: '100%', maxWidth: 320, gap: 12 },
  button: {
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  note: { marginTop: 18, fontSize: 11.5, textAlign: 'center' }
})
