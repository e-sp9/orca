import { chatJa } from '../locales/pod-chat-ja'
import { Pressable, StyleSheet, Text, View, ScrollView } from 'react-native'
import { QrIcon } from './PodIcons'
import { SaboLogo, Sweep } from './PodVector'
import { POD_DARK, SABO_BLACK } from './pod-theme'
import { PodStatusBar } from './PodStatusBar'

export function PodPairingWelcome({
  onScan,
  onPaste,
  topInset,
  bottomInset = 0
}: {
  onScan: () => void
  onPaste: () => void
  topInset: number
  bottomInset?: number
}) {
  return (
    <View style={{ flex: 1, backgroundColor: SABO_BLACK }} testID="pod-welcome">
      <PodStatusBar mode="dark" />
      <Sweep />
      <ScrollView
        contentContainerStyle={[
          styles.safe,
          { paddingTop: topInset + 32, paddingBottom: bottomInset + 54 }
        ]}
      >
        <SaboLogo scale={1.9} />
        <Text style={styles.sub}>{chatJa.welcome}</Text>
        <Pressable
          testID="pod-pair-scan"
          accessibilityRole="button"
          onPress={onScan}
          style={[styles.button, { backgroundColor: POD_DARK.ink }]}
        >
          <QrIcon color={SABO_BLACK} size={19} />
          <Text style={[styles.label, { color: SABO_BLACK }]}>{chatJa.scanQr}</Text>
        </Pressable>
        <Pressable
          testID="pod-pair-paste"
          accessibilityRole="button"
          onPress={onPaste}
          style={[styles.button, { backgroundColor: POD_DARK.surfaceSoft }]}
        >
          <Text style={[styles.label, { color: POD_DARK.ink }]}>{chatJa.pasteCode}</Text>
        </Pressable>
      </ScrollView>
    </View>
  )
}
const styles = StyleSheet.create({
  safe: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12
  },
  sub: {
    color: POD_DARK.ink2,
    fontSize: 15,
    lineHeight: 24,
    maxWidth: 260,
    textAlign: 'center',
    marginBottom: 28
  },
  button: {
    width: '100%',
    maxWidth: 320,
    minHeight: 52,
    padding: 10,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  label: { fontSize: 15, fontWeight: '600' }
})
