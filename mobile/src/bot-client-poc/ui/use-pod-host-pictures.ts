// The pictures the desktop set for the host's bots, read through the facade and kept per host (the
// demo host's in memory only). A bot's picture shows at once from what was kept; the host is asked
// only for uploads not yet read for their version.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot } from '../core/pod-chat-model'
import {
  createPodHostPictures,
  podHostPicturesKey,
  type PodHostPicture
} from '../core/pod-host-pictures'

const NONE: ReadonlyMap<string, PodHostPicture> = new Map()
const noSubscription = () => () => {}
const nothing = () => NONE

export function usePodHostPictures(input: {
  facade: Pick<PodChatFacade, 'source' | 'readBotAvatar'>
  hostId: string
  bots: readonly PodBot[]
  /** The list is the host's current one: pictures of bots it no longer lists are let go. */
  pinnedIds: readonly string[]
  retry: number
  complete: boolean
}): ReadonlyMap<string, PodHostPicture> {
  const { facade, hostId, bots, complete, pinnedIds, retry } = input
  const pictures = useMemo(() => {
    const read = facade.readBotAvatar?.bind(facade)
    if (!read) {
      return null
    }
    const demo = facade.source === 'mock'
    return createPodHostPictures({
      key: podHostPicturesKey(demo ? `demo:${hostId}` : hostId),
      storage: demo ? null : AsyncStorage,
      read
    })
  }, [facade, hostId])
  const lastRetry = useRef(retry)
  useEffect(() => (pictures ? () => pictures.close() : undefined), [pictures])
  useEffect(() => {
    pictures?.sync(bots, complete, pinnedIds, lastRetry.current !== retry)
    lastRetry.current = retry
  }, [pictures, bots, complete, pinnedIds, retry])
  return useSyncExternalStore(
    pictures?.subscribe ?? noSubscription,
    pictures?.current ?? nothing,
    pictures?.current ?? nothing
  )
}
