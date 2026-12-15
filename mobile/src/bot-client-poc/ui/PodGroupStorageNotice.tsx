import { sectionsJa } from '../locales/pod-sections-ja'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import type { PodOrganize } from './use-pod-organize'

export type PodGroupStorage = Pick<
  PodOrganize,
  'groupsReady' | 'groupsReadFailed' | 'groupsSaveStatus' | 'reloadGroups' | 'retryGroupsSave'
>

export function PodGroupStorageNotice({ storage }: { storage: PodGroupStorage }) {
  const theme = usePodTheme()
  const readFailed = storage.groupsReadFailed
  if (!readFailed && storage.groupsSaveStatus !== 'failed') {
    return null
  }
  const label = readFailed ? '再読み込み' : '再保存'
  return (
    <View style={styles.notice}>
      <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: theme.ink3 }]}>
        {readFailed ? sectionsJa.loadFailed : sectionsJa.saveFailed}
      </Text>
      <Pressable
        testID={readFailed ? 'pod-groups-reload' : 'pod-groups-retry-save'}
        accessibilityRole="button"
        onPress={readFailed ? storage.reloadGroups : storage.retryGroupsSave}
        style={[styles.retry, { backgroundColor: theme.pillButton }]}
      >
        <Text style={{ color: theme.pillButtonText, fontWeight: '600' }}>{label}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  notice: { alignItems: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 8 },
  detail: { fontSize: 13.5, lineHeight: 20 },
  retry: {
    minHeight: POD_MIN_TAP_TARGET,
    paddingHorizontal: 18,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    justifyContent: 'center'
  }
})
