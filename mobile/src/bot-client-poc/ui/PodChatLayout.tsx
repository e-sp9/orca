import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { PodOverlayBackground } from './PodOverlay'
import { PodToast, type PodToastAction } from './PodToast'
import { SABO_BLACK, POD_LIST_PANE_WIDTH, usePodTheme } from './pod-theme'

export function PodChatLayout({
  wide,
  showSidebar,
  showMobileList,
  topInset,
  bottomInset,
  list,
  chat,
  sheet,
  toast,
  toastAction = null,
  onCloseMenu
}: {
  wide: boolean
  showSidebar: boolean
  showMobileList: boolean
  topInset: number
  bottomInset: number
  list: ReactNode
  chat: ReactNode
  sheet: ReactNode
  toast: string | null
  toastAction?: PodToastAction | null
  onCloseMenu: (() => void) | null
}) {
  const theme = usePodTheme()
  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: !wide && showMobileList ? topInset : 0,
          backgroundColor: !wide && showMobileList ? SABO_BLACK : theme.bg
        }
      ]}
    >
      <PodOverlayBackground covered={sheet != null} style={styles.root}>
        {wide ? (
          <View style={styles.twoPane}>
            {showSidebar ? (
              <View
                style={[
                  styles.listPane,
                  {
                    borderRightColor: theme.border,
                    backgroundColor: theme.sidebar,
                    paddingTop: topInset
                  }
                ]}
              >
                <PodOverlayBackground covered={onCloseMenu !== null} style={styles.root}>
                  {list}
                </PodOverlayBackground>
                {onCloseMenu ? (
                  <Pressable
                    testID="pod-menu-outside-list"
                    tabIndex={-1}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    onPress={onCloseMenu}
                    style={[StyleSheet.absoluteFill, styles.outsideList]}
                  />
                ) : null}
              </View>
            ) : null}
            {chat}
          </View>
        ) : showMobileList ? (
          list
        ) : (
          chat
        )}
      </PodOverlayBackground>
      {sheet}
      {/* Over the sheets: an undo stays in reach from the chat sheet a sweep was made in. */}
      {toast ? <PodToast message={toast} action={toastAction} bottom={96 + bottomInset} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  outsideList: { zIndex: 30 },
  twoPane: { flex: 1, flexDirection: 'row' },
  listPane: { width: POD_LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth * 2 }
})
