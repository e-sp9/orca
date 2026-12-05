// First run: scattered bot glyphs around the name, and the two ways to pair with the desktop —
// scan its QR code, or paste the pairing code. Both hand off to the official pairing screens.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { QrIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

const FLOATS: Array<{ glyph: PodGlyph; size: number; style: object }> = [
  {
    glyph: { shape: 'squircle', color: '#c97a2b' },
    size: 58,
    style: { top: 48, left: 30, transform: [{ rotate: '-8deg' }] }
  },
  {
    glyph: { shape: 'hex', color: '#1f7aec' },
    size: 52,
    style: { top: 96, right: 34, transform: [{ rotate: '10deg' }] }
  },
  {
    glyph: { shape: 'clover', color: '#16a34a' },
    size: 46,
    style: { bottom: 132, left: 24, transform: [{ rotate: '-6deg' }] }
  },
  {
    glyph: { shape: 'diamond', color: '#7c3aed' },
    size: 50,
    style: { bottom: 92, right: 28, transform: [{ rotate: '8deg' }] }
  },
  {
    glyph: { shape: 'circle', color: '#141414' },
    size: 64,
    style: { bottom: 18, alignSelf: 'center' }
  }
]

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
  return (
    <View
      style={[styles.view, { backgroundColor: theme.bg, paddingTop: topInset }]}
      testID="pod-welcome"
    >
      {FLOATS.map((float, index) => (
        <View key={index} style={[styles.float, float.style]} pointerEvents="none">
          <PodBotGlyph glyph={float.glyph} size={float.size} ringColor={theme.bg} />
        </View>
      ))}
      <Text style={[styles.title, { color: theme.ink }]}>PodChat</Text>
      <Text style={[styles.sub, { color: theme.ink2 }]}>
        自宅の Orca Bot たちと、{'\n'}チャットの延長で仕事を進める。
      </Text>
      <View style={styles.buttons}>
        <Pressable
          testID="pod-pair-scan"
          accessibilityRole="button"
          onPress={onScan}
          style={[styles.button, { backgroundColor: theme.pillButton }]}
        >
          <QrIcon color={theme.pillButtonText} size={16} />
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
        非公式 OSS クライアント（仮名）· E2EE / Direct & Relay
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
  float: { position: 'absolute', opacity: 0.96 },
  title: { fontSize: 30, fontWeight: '700', letterSpacing: -1, marginBottom: 8 },
  sub: { fontSize: 14.5, textAlign: 'center', lineHeight: 21, marginBottom: 28, maxWidth: 280 },
  buttons: { width: '100%', maxWidth: 280, gap: 10 },
  button: {
    height: 44,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  buttonText: { fontSize: 14, fontWeight: '600' },
  note: { marginTop: 16, fontSize: 11 }
})
