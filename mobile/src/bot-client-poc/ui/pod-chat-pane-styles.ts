import { StyleSheet } from 'react-native'
import { POD_CHAT_MAX_WIDTH, type PodTheme } from './pod-theme'

export function podChatPaneStyles(theme: PodTheme, dockTop: number) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: theme.bg },
    content: { flex: 1 },
    messages: { flex: 1 },
    messagesContent: {
      paddingHorizontal: 16,
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH,
      alignSelf: 'center'
    },
    notice: { color: theme.ink3, fontSize: 13, textAlign: 'center', paddingVertical: 10 },
    hello: { alignItems: 'center', paddingTop: 72, paddingHorizontal: 24, gap: 8 },
    helloName: {
      color: theme.ink,
      fontSize: 18,
      fontWeight: '600',
      textAlign: 'center',
      marginTop: 8
    },
    helloText: { color: theme.ink3, fontSize: 13.5, textAlign: 'center' },
    workingGap: { marginTop: 14 },
    latestWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
    latest: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center'
    },
    dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: dockTop },
    chipColumn: {
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH + 24,
      alignSelf: 'center',
      paddingHorizontal: 16
    }
  })
}
