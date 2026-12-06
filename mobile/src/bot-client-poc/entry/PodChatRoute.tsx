// Wires PodChat into the official app: the first paired desktop through the shared host client
// (Direct / Relay, E2EE, reconnect all upstream's), the official pairing screens, and the official
// photo picker. Only a PodChat build has this route (any other goes home), and `?demo=1` runs the
// same screens on the in-memory host only where the build allows the demo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { loadHosts } from '../../host-catalog/host-store'
import type { HostProfile } from '../../host-catalog/host-profile'
import { handOffPastedPairingCode } from '../../pairing/pasted-pairing-code'
import { fitMobileAgentImages } from '../../files/attachments/mobile-agent-image-fit'
import { useMediaPicker } from '../../platform/media-picking/media-picker'
import { useHostClient } from '../../transport/connection/host-client-hooks'
import { useHostStatusGates } from '../../transport/connection/host-status-gates'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import type { PodImageDraft } from '../core/pod-chat-model'
import { PodChatApp } from '../ui/PodChatApp'
import { POD_CHAT_DEMO_ENABLED, POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'
import { podChatRouteMode } from './pod-chat-route-mode'

let picked = 0

// PodChat draws its own floating chrome, so the official stack's title bar stays hidden here.
const NO_HEADER = { headerShown: false } as const

export function PodChatRoute() {
  const params = useLocalSearchParams<{ demo?: string }>()
  const mode = podChatRouteMode({
    entryEnabled: POD_CHAT_ENTRY_ENABLED,
    demoEnabled: POD_CHAT_DEMO_ENABLED,
    demoParam: params.demo
  })
  if (mode === 'home') {
    return <Redirect href="/" />
  }
  return <PodChatScreen key={mode} demo={mode === 'demo'} />
}

function PodChatScreen({ demo }: { demo: boolean }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [hosts, setHosts] = useState<HostProfile[] | null>(null)
  const picker = useMediaPicker()

  // Re-read on focus: coming back from the pairing screens adds a host.
  useFocusEffect(
    useCallback(() => {
      let live = true
      void loadHosts()
        .then((list) => live && setHosts(list))
        .catch(() => live && setHosts([]))
      return () => {
        live = false
      }
    }, [])
  )

  const host = hosts?.[0] ?? null
  const { client, state } = useHostClient(demo ? undefined : host?.id)
  // The host's capabilities decide which optional fields an item answer may carry.
  const gates = useHostStatusGates({ hostId: host?.id, client, connState: state })
  const capabilities = useRef<readonly string[]>([])
  useEffect(() => {
    capabilities.current = gates.hostCapabilities
  }, [gates.hostCapabilities])
  const mock = useMemo(() => (demo ? createMockPodChat() : null), [demo])
  const rpc = useMemo(
    () =>
      client && host
        ? createRpcPodChat({
            client,
            host: { id: host.id, name: host.personalName ?? host.name },
            capabilities: () => capabilities.current
          })
        : null,
    [client, host]
  )

  const pickImages = useCallback(async (): Promise<PodImageDraft[]> => {
    const drafts: PodImageDraft[] = []
    for await (const image of picker.pickImages('library')) {
      // The official fitter shrinks each photo to what the host's chat takes.
      for (const fitted of await fitMobileAgentImages(image)) {
        picked += 1
        drafts.push({
          id: `pick-${picked}`,
          name: fitted.fileName ?? `screenshot-${picked}.jpg`,
          base64: fitted.base64,
          previewUri: fitted.uri ?? `data:${fitted.mime ?? 'image/jpeg'};base64,${fitted.base64}`
        })
      }
    }
    return drafts
  }, [picker])

  const pairScan = useCallback(() => router.push('/pair-scan'), [router])
  const pairPaste = useCallback(() => {
    void Clipboard.getStringAsync()
      .catch(() => '')
      .then((text) => {
        if (text.trim().length > 0) {
          handOffPastedPairingCode(text.trim())
        }
        router.push('/pair-scan')
      })
  }, [router])

  const facade = mock ?? rpc
  if (!demo && (hosts === null || (host !== null && rpc === null))) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Stack.Screen options={NO_HEADER} />
        <ActivityIndicator />
      </View>
    )
  }
  return (
    <>
      <Stack.Screen options={NO_HEADER} />
      <PodChatApp
        key={JSON.stringify([demo ? 'demo' : 'paired', demo ? null : host?.id])}
        facade={facade}
        onPairScan={pairScan}
        onPairPaste={pairPaste}
        pickImages={pickImages}
        insets={{ top: insets.top, bottom: insets.bottom }}
      />
    </>
  )
}
