import { usePodHostFacade } from './use-pod-host-facade'
import { openPodDirectAlerts } from './pod-direct-alerts'
// Wires PodChat into the official app: the first paired desktop through the shared host client
// (Direct / Relay, E2EE, reconnect all upstream's), the official pairing screens, and the official
// photo picker. Only a PodChat build has this route (any other goes home), and `?demo=1` runs the
// same screens on the in-memory host only where the build allows the demo (`&usage=` picks the AI
// usage it reports, as the web preview's query does).
import type { PodAlertTarget } from '../core/pod-notify-model'
import { listenPodAlert, podNotifyPresenter } from './pod-notify-presenter'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { loadHosts } from '../../host-catalog/host-store'
import type { HostProfile } from '../../host-catalog/host-profile'
import { handOffPastedPairingCode } from '../../pairing/pasted-pairing-code'
import { useForceReconnect, useHostClient } from '../../transport/connection/host-client-hooks'
import { useHostStatusGates } from '../../transport/connection/host-status-gates'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podDemoUsageScenario } from '../adapters/mock-pod-chat-demo-usage'
import { POD_DEMO_PINNED_IDS } from '../adapters/mock-pod-chat-demo-organize'
import { createRpcPodChat, podHostState } from '../adapters/rpc-pod-chat'
import { podThreadDeletion } from '../adapters/rpc-pod-chat-sessions'
import type { PodImageDraft, PodPickedImages } from '../core/pod-chat-model'
import { podFitImage, podImageDraft, podImageFailureText } from '../core/pod-image-fit'
import { PodChatApp as BasePodChatApp } from '../ui/PodChatApp'
import { POD_CHAT_DEMO_ENABLED, POD_CHAT_ENTRY_ENABLED } from './pod-chat-entry-flag'
import { podChatRouteMode } from './pod-chat-route-mode'
import { usePodImageCanvas } from './use-pod-image-canvas'
import { usePodPhotoPicker } from './use-pod-photo-picker'

const PodChatApp: typeof BasePodChatApp =
  process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
    ? require('./PodHealthApp').PodHealthApp
    : BasePodChatApp

let picked = 0
const NO_CAPABILITIES: readonly string[] = []

// PodChat draws its own floating chrome, so the official stack's title bar stays hidden here.
const NO_HEADER = { headerShown: false } as const

export function PodChatRoute() {
  const params = useLocalSearchParams<{
    demo?: string
    conn?: string
    needs?: string
    usage?: string
    alerts?: string
  }>()
  const mode = podChatRouteMode({
    entryEnabled: POD_CHAT_ENTRY_ENABLED,
    demoEnabled: POD_CHAT_DEMO_ENABLED,
    demoParam: params.demo
  })
  if (mode === 'home') {
    return <Redirect href="/" />
  }
  return (
    <PodAlertRoute
      conn={params.conn}
      demo={mode === 'demo'}
      needs={params.needs}
      usage={params.usage}
      alerts={params.alerts === '1'}
    />
  )
}

function PodAlertRoute(params: {
  conn?: string
  demo: boolean
  needs?: string
  usage?: string
  alerts: boolean
}) {
  const [target, setTarget] = useState<PodAlertTarget | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  useFocusEffect(
    useCallback(
      () =>
        listenPodAlert((next) => {
          if (next.hostId === 'mock' && !POD_CHAT_DEMO_ENABLED) {
            return
          }
          setTarget(next)
          setSelected(next.hostId)
        }),
      []
    )
  )
  const demo = selected ? selected === 'mock' && POD_CHAT_DEMO_ENABLED : params.demo
  const usage = demo ? podDemoUsageScenario(params.usage) : null
  return (
    <PodChatScreen
      key={JSON.stringify([demo, usage, params.needs])}
      conn={params.conn}
      demo={demo}
      needs={params.needs === 'elsewhere' ? 'elsewhere' : undefined}
      usage={usage}
      selected={selected}
      target={target}
      onHandled={() => setTarget(null)}
      demoAlerts={params.alerts || selected === 'mock'}
    />
  )
}

function PodChatScreen({
  conn,
  demo,
  needs,
  usage,
  selected,
  target,
  onHandled,
  demoAlerts
}: {
  conn?: string
  selected: string | null
  target: PodAlertTarget | null
  onHandled: () => void
  demoAlerts: boolean
  demo: boolean
  needs?: 'elsewhere'
  usage: ReturnType<typeof podDemoUsageScenario> | null
}) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [hosts, setHosts] = useState<HostProfile[] | null>(null)
  const pickPhotos = usePodPhotoPicker()
  const { canvas, host: canvasHost } = usePodImageCanvas()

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

  const host = hosts?.find((each) => each.id === selected) ?? hosts?.[0] ?? null
  const forceReconnect = useForceReconnect()
  const { client, state } = useHostClient(demo ? undefined : host?.id)
  // The host's capabilities decide which optional fields an item answer may carry.
  const gates = useHostStatusGates({ hostId: host?.id, client, connState: state })
  const verifiedCapabilities =
    gates.statusReadable && !gates.statusPending ? gates.hostCapabilities : NO_CAPABILITIES
  const capabilities = useRef(NO_CAPABILITIES)
  useLayoutEffect(() => {
    capabilities.current = gates.hostCapabilities
  }, [gates.hostCapabilities])
  const deleteAvailability = demo
    ? 'available'
    : podThreadDeletion(verifiedCapabilities, podHostState(state))
  const mock = useMemo(
    () => (demo ? createMockPodChat({ conn, demoAlerts, needs, usage: usage ?? undefined }) : null),
    [demo, usage, demoAlerts, conn, needs]
  )
  const id = host?.id
  const name = host?.personalName ?? host?.name
  const endpoint = host?.endpoint
  const publicKeyB64 = host?.publicKeyB64
  const latestHost = useRef(host)
  useLayoutEffect(() => {
    latestHost.current = host
  }, [host])
  const live = useMemo(
    () =>
      client && id !== undefined && name !== undefined && endpoint !== undefined
        ? {
            ...createRpcPodChat({
              client,
              host: { id, name, endpoint },
              capabilities: () => capabilities.current
            }),
            openDirectAlerts: () => {
              const selectedHost = latestHost.current
              return selectedHost?.id === id && selectedHost.publicKeyB64 === publicKeyB64
                ? openPodDirectAlerts(selectedHost, client)
                : null
            }
          }
        : null,
    [client, id, name, endpoint, publicKeyB64]
  )
  const reconnect = useCallback(() => {
    if (id !== undefined) {
      void forceReconnect?.(id).catch(() => {})
    }
  }, [forceReconnect, id])
  const rpc = usePodHostFacade(id, live, reconnect)

  // The official picker reads each photo; the official fitter's rules shrink it on this screen's
  // own canvas (the official fitter itself draws on a page's canvas, which a native screen lacks).
  const pickImages = useCallback(
    async (room: number): Promise<PodPickedImages> => {
      const images: PodImageDraft[] = []
      try {
        for await (const image of pickPhotos()) {
          const fitted = await podFitImage({ base64: image.base64 }, canvas, room - images.length)
          for (const each of fitted) {
            picked += 1
            // A tile shows its own slice, never the uncut picture.
            images.push(
              podImageDraft(
                each,
                `pick-${picked}`,
                each.base64 === image.base64 ? image.uri : undefined
              )
            )
          }
        }
      } catch (failure) {
        // The pictures read before the failure stay; the failure says what stopped the rest.
        return { images, failure: podImageFailureText(failure) }
      }
      return { images }
    },
    [pickPhotos, canvas]
  )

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
        presenter={podNotifyPresenter}
        alertTarget={target}
        onAlertHandled={onHandled}
        deleteAvailability={deleteAvailability}
        onPairScan={pairScan}
        onPairPaste={pairPaste}
        pickImages={pickImages}
        insets={{ top: insets.top, bottom: insets.bottom }}
        // The demo host starts with three bots pinned; a paired desktop starts with none.
        initialPinnedIds={demo ? POD_DEMO_PINNED_IDS : undefined}
      />
      {canvasHost}
    </>
  )
}
