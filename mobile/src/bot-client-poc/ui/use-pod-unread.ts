import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useMemo } from 'react'
import type { PodBot, PodHostLink } from '../core/pod-chat-model'
import { createPodJsonStore, createPodMemoryStore } from '../core/pod-stored'
import { usePodStored } from './use-pod-stored'

type Seen = ReadonlyMap<string, number>
const empty: Seen = new Map()
function parse(raw: string | null): Seen | null {
  if (!raw) {
    return null
  }
  try {
    const entries: unknown = JSON.parse(raw)
    if (!Array.isArray(entries)) {
      return null
    }
    const times = new Map<string, number>()
    for (const pair of entries) {
      if (
        Array.isArray(pair) &&
        typeof pair[0] === 'string' &&
        typeof pair[1] === 'number' &&
        Number.isFinite(pair[1])
      ) {
        times.set(pair[0], pair[1])
      }
    }
    return times
  } catch {
    return null
  }
}

export function usePodUnread(
  host: PodHostLink,
  demo: boolean,
  bots: readonly PodBot[],
  visible: string | null
) {
  const store = useMemo(
    () =>
      demo
        ? createPodMemoryStore<Seen>()
        : createPodJsonStore<Seen>(
            AsyncStorage,
            `podchat.seen.v1.${encodeURIComponent(host.hostId)}`,
            { parse, serialize: (value) => JSON.stringify([...value]) }
          ),
    [host.hostId, demo]
  )
  const { value, status, change } = usePodStored<Seen, Seen>(
    store,
    empty,
    (seen, updates) => new Map([...seen, ...updates])
  )
  useEffect(() => {
    if (status !== 'loaded') {
      return
    }
    // First observation establishes a baseline. Only opening the bot advances it afterwards.
    change((seen) => {
      const updates = new Map<string, number>()
      for (const bot of bots) {
        const at = bot.lastActiveAt ?? 0
        if (!seen.has(bot.id) || (bot.id === visible && at > (seen.get(bot.id) ?? 0))) {
          updates.set(bot.id, at)
        }
      }
      return updates.size ? updates : null
    }, 'loaded')
  }, [bots, visible, status, change])
  return useMemo(
    () =>
      new Set(
        bots
          .filter(
            (bot) => bot.id !== visible && (bot.lastActiveAt ?? 0) > (value.get(bot.id) ?? Infinity)
          )
          .map((bot) => bot.id)
      ),
    [value, visible, bots]
  )
}
