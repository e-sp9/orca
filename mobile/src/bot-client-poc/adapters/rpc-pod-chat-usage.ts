// The host's AI usage for PodChat. One `accounts.subscribe` stream per host while a screen listens
// (the official decoder reads it), shared by every listener and closed with the last one, so the
// desktop never keeps polling for a phone that went to the background. A snapshot the official
// decoder refuses whole (one provider's value out of its range) is read once more through PodChat's
// own typed `accounts.list`, whose per-provider reading keeps the providers that are fine.
// 今すぐ更新 asks the host to fetch again, one request at a time and then not again for a while:
// a forced fetch skips the providers' Retry-After, and Claude's usage endpoint limits callers hard.
// A late `accounts.list` answer never rolls back what the stream delivered meanwhile (Antigravity
// is read on its own lane and arrives on the stream after the list answered).
import { subscribeAccountsSnapshots } from '../../accounts/accounts-snapshot-stream'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { RpcIncompatibleReplyError } from '../../transport/rpc/rpc-incompatible-reply-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { RpcRefusedError } from '../../transport/rpc/rpc-refused-error'
import {
  POD_USAGE_EMPTY_STATE,
  POD_USAGE_PROVIDERS,
  type PodUsageProvider,
  type PodUsageProviderId,
  type PodUsageRefreshOutcome,
  type PodUsageState
} from '../core/pod-usage-model'
import { projectPodUsage, type PodUsageProjection } from './rpc-pod-chat-usage-projection'
import { PodUsageWireSchema, type PodUsageWire } from './rpc-pod-chat-usage-wire'

/** After a 今すぐ更新, the next one waits this long. */
export const POD_USAGE_REFRESH_COOLDOWN_MS = 30_000
export const POD_USAGE_REFRESH_TIMEOUT_MS = 60_000
/** The least time between two reads that stand in for a stream snapshot PodChat couldn't take. */
export const POD_USAGE_FALLBACK_GAP_MS = 60_000
/** Stand-in reads in a row without a good snapshot between them, before PodChat waits for one. */
export const POD_USAGE_FALLBACK_LIMIT = 3
const FALLBACK_TIMEOUT_MS = 20_000

export const podUsageRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.usage-read',
    method: 'accounts.list',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-usage', PodUsageWireSchema)
  })
)

type RefreshFailure = Extract<PodUsageRefreshOutcome, { status: 'failed' }>['reason']

/** A failed request in PodChat's own words: its message (the host's, in English) never leaves. */
export function podUsageFailureReason(error: unknown, connected: boolean): RefreshFailure {
  if (error instanceof RpcRefusedError) {
    return error.code === 'method_not_found' ? 'unsupported' : 'refused'
  }
  if (error instanceof RpcIncompatibleReplyError) {
    return 'unreadable'
  }
  if (isRpcDeliveryUnknown(error)) {
    return 'timeout'
  }
  return connected ? 'timeout' : 'offline'
}

type Kept = { providers: readonly PodUsageProvider[]; slots: PodUsageProjection['slots'] }

function newer(next: PodUsageProvider, kept: PodUsageProvider): boolean {
  return next.updatedAt !== null && (kept.updatedAt === null || next.updatedAt > kept.updatedAt)
}

function older(next: PodUsageProvider, kept: PodUsageProvider): boolean {
  return next.updatedAt !== null && kept.updatedAt !== null && next.updatedAt < kept.updatedAt
}

/**
 * Takes each provider from the newer answer. About the same login, an older reading never replaces
 * a newer one. A list answer the stream overtook (`streamedSince`) gives way to the stream unless
 * it carries a strictly newer reading of the same login: the stream already said who is selected.
 */
export function mergePodUsage(
  kept: Kept | null,
  next: PodUsageProjection,
  streamedSince: boolean
): Kept {
  if (!kept) {
    return next
  }
  const providers: PodUsageProvider[] = []
  const slots: Record<PodUsageProviderId, string | null> = { ...next.slots }
  POD_USAGE_PROVIDERS.forEach((id, index) => {
    const before = kept.providers[index]
    const after = next.providers[index]
    const sameSlot = kept.slots[id] !== null && kept.slots[id] === next.slots[id]
    const keepBefore = streamedSince
      ? !(sameSlot && newer(after, before))
      : sameSlot && older(after, before)
    providers.push(keepBefore ? before : after)
    if (keepBefore) {
      slots[id] = kept.slots[id]
    }
  })
  return { providers, slots }
}

type Timer = ReturnType<typeof setTimeout>

type ListParams = {
  refreshUsage: boolean
  refreshStaleUsage?: boolean
  displayedAccounts?: ['claude', 'codex']
}

export function createRpcPodChatUsage(client: RpcClient) {
  const listeners = new Set<(state: PodUsageState) => void>()
  let state: PodUsageState = POD_USAGE_EMPTY_STATE
  let kept: Kept | null = null
  let stopStream: (() => void) | null = null
  /** Moves each time the stream opens or closes, so a closed stream's late frames are dropped. */
  let streamEpoch = 0
  /** Counts the snapshots taken from the stream, so a list answer knows the stream overtook it. */
  let streamed = 0
  let refreshing: Promise<PodUsageRefreshOutcome> | null = null
  let cooldownTimer: Timer | null = null
  const fallback: { running: boolean; lastAt: number; inARow: number; timer: Timer | null } = {
    running: false,
    lastAt: -Infinity,
    inARow: 0,
    timer: null
  }

  const emit = (next: Partial<PodUsageState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) {
      listener(state)
    }
  }

  const take = (projection: PodUsageProjection, streamedSince: boolean, live: boolean) => {
    kept = mergePodUsage(kept, projection, streamedSince)
    emit({ status: 'ready', usage: { providers: kept.providers }, live })
  }

  const readWire = (value: unknown): PodUsageWire | null => {
    const parsed = PodUsageWireSchema.safeParse(value)
    return parsed.success ? parsed.data : null
  }

  /** An `accounts.list` answer, unless the connection it was asked on is gone. */
  const request = async (
    params: ListParams,
    timeoutMs: number
  ): Promise<{ wire: PodUsageWire; startedAt: number } | null> => {
    const generation = client.getGeneration?.()
    const startedAt = streamed
    const reply = await podUsageRead.request(client, params, {
      timeoutMs,
      budgetSpansConnect: true,
      failWhenDisconnected: true
    })
    const wire = podUsageRead.interpret(reply)
    return client.getGeneration?.() === generation ? { wire, startedAt } : null
  }

  /** With nothing read yet, a host that refuses or an answer PodChat can't read is said once; a
   *  timeout or a lost link leaves the sheet waiting, as the stream may still answer. */
  const failedWithNothing = (reason: RefreshFailure) => {
    if (state.usage !== null) {
      return
    }
    if (reason === 'unsupported' || reason === 'refused') {
      emit({ status: 'unavailable' })
    } else if (reason === 'unreadable') {
      emit({ status: 'unreadable' })
    }
  }

  /** Stands in for a snapshot the stream couldn't give: at most once a minute, a few in a row. */
  const readInstead = () => {
    if (
      fallback.running ||
      fallback.timer !== null ||
      fallback.inARow >= POD_USAGE_FALLBACK_LIMIT
    ) {
      return
    }
    const wait = fallback.lastAt + POD_USAGE_FALLBACK_GAP_MS - Date.now()
    if (wait > 0) {
      fallback.timer = setTimeout(() => {
        fallback.timer = null
        readInstead()
      }, wait)
      return
    }
    if (listeners.size === 0 || client.getState() !== 'connected') {
      return
    }
    fallback.running = true
    fallback.lastAt = Date.now()
    fallback.inARow += 1
    const epoch = streamEpoch
    void request({ refreshUsage: false, refreshStaleUsage: true }, FALLBACK_TIMEOUT_MS)
      .then((answer) => {
        if (answer && epoch === streamEpoch) {
          take(projectPodUsage(answer.wire), streamed !== answer.startedAt, state.live)
        }
      })
      .catch((error: unknown) => {
        if (epoch === streamEpoch) {
          failedWithNothing(podUsageFailureReason(error, client.getState() === 'connected'))
        }
      })
      .finally(() => {
        fallback.running = false
      })
  }

  const openStream = () => {
    streamEpoch += 1
    const epoch = streamEpoch
    fallback.inARow = 0
    stopStream = subscribeAccountsSnapshots(client, {
      onSnapshot: (snapshot) => {
        if (epoch !== streamEpoch) {
          return
        }
        const wire = readWire(snapshot)
        if (!wire) {
          readInstead()
          return
        }
        streamed += 1
        fallback.inARow = 0
        take(projectPodUsage(wire), false, true)
      },
      onInvalidSnapshot: () => {
        if (epoch === streamEpoch) {
          readInstead()
        }
      },
      onStreamError: () => {
        if (epoch === streamEpoch) {
          // Not opened again here: the screen opens it the next time it comes back or reconnects.
          emit({ live: false })
          readInstead()
        }
      }
    })
  }

  const closeStream = () => {
    streamEpoch += 1
    stopStream?.()
    stopStream = null
    if (fallback.timer !== null) {
      clearTimeout(fallback.timer)
      fallback.timer = null
    }
    state = { ...state, live: false }
  }

  const startCooldown = () => {
    if (cooldownTimer !== null) {
      clearTimeout(cooldownTimer)
    }
    const availableAt = Date.now() + POD_USAGE_REFRESH_COOLDOWN_MS
    emit({ refresh: { running: false, availableAt } })
    cooldownTimer = setTimeout(() => {
      cooldownTimer = null
      emit({ refresh: { running: false, availableAt: null } })
    }, POD_USAGE_REFRESH_COOLDOWN_MS)
  }

  const runRefresh = async (): Promise<PodUsageRefreshOutcome> => {
    emit({ refresh: { running: true, availableAt: null } })
    try {
      const answer = await request(
        { refreshUsage: true, displayedAccounts: ['claude', 'codex'] },
        POD_USAGE_REFRESH_TIMEOUT_MS
      )
      if (answer) {
        take(projectPodUsage(answer.wire), streamed !== answer.startedAt, state.live)
      }
      return { status: 'ok' }
    } catch (error) {
      const reason = podUsageFailureReason(error, client.getState() === 'connected')
      failedWithNothing(reason)
      return { status: 'failed', reason }
    } finally {
      refreshing = null
      startCooldown()
    }
  }

  return {
    /** The usage as it stands now, then each change; the first listener opens the stream. */
    subscribeUsage(listener: (next: PodUsageState) => void): () => void {
      listeners.add(listener)
      listener(state)
      if (listeners.size === 1) {
        openStream()
      }
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) {
          closeStream()
        }
      }
    },
    /** 今すぐ更新: one request however often it is pressed, then a pause before the next. */
    refreshUsage(): Promise<PodUsageRefreshOutcome> {
      if (refreshing) {
        return refreshing
      }
      if (state.refresh.availableAt !== null && Date.now() < state.refresh.availableAt) {
        return Promise.resolve({ status: 'failed', reason: 'cooldown' })
      }
      if (client.getState() !== 'connected') {
        return Promise.resolve({ status: 'failed', reason: 'offline' })
      }
      refreshing = runRefresh()
      return refreshing
    }
  }
}
