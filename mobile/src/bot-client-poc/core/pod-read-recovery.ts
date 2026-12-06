// How PodChat's reads ride out a connection switch. The official logical client rejects a request
// still out on the old connection ("RPC interrupted by connection migration") when it moves between
// Direct and Relay or to a replacement session; the same read sent again lands on the new one. Only
// reads come through here: a write that may have reached the host settles as unknown, never re-sent.
import type { PodHostLink } from './pod-chat-model'

/** Shown when a list's reads kept landing on a connection switch. */
export const POD_SWITCH_INTERRUPTED = '接続の切り替え中に読み込みが中断されました'

/** The waits before each repeat of an interrupted read; their count is the repeat limit. */
export const POD_READ_RETRY_DELAYS_MS: readonly number[] = [250, 750, 1500]

export type PodReadRetryOptions = {
  /** Whether this failure is one a repeat can fix (a connection switch). */
  retryable: (error: unknown) => boolean
  delaysMs?: readonly number[]
  /** The screen moved on: stop repeating and fail with the last error. */
  signal?: AbortSignal
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })
}

/** Runs a read, repeating it after a short wait while it fails retryably, up to the delay list's length. */
export async function podRetryRead<T>(
  read: () => Promise<T>,
  { retryable, delaysMs = POD_READ_RETRY_DELAYS_MS, signal }: PodReadRetryOptions
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await read()
    } catch (error) {
      const delay = delaysMs[attempt]
      if (delay === undefined || signal?.aborted || !retryable(error)) {
        throw error
      }
      await pause(delay, signal)
      if (signal?.aborted) {
        throw error
      }
    }
  }
}

/** For a reader that answers a miss (null, `unreachable`) instead of throwing: a miss whose read
 *  crossed a connection switch (`epoch` moved meanwhile) is read again on the new connection. */
export async function podReadAgainIfSwitched<T>(
  read: () => Promise<T>,
  {
    missed,
    epoch,
    delaysMs = POD_READ_RETRY_DELAYS_MS,
    signal
  }: {
    missed: (value: T) => boolean
    /** The transport's connection count; undefined where it has none (nothing is repeated). */
    epoch: () => number | undefined
    delaysMs?: readonly number[]
    signal?: AbortSignal
  }
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const before = epoch()
    const value = await read()
    const delay = delaysMs[attempt]
    if (
      !missed(value) ||
      before === undefined ||
      epoch() === before ||
      delay === undefined ||
      signal?.aborted
    ) {
      return value
    }
    await pause(delay, signal)
    if (signal?.aborted) {
      return value
    }
  }
}

/** A read that failed after its repeats: `reason` in words for people (null when only the host's
 *  own words are known), `detail` those words, kept small on screen for a bug report. */
export type PodReadFailure = { reason: string | null; detail: string | null }

export class PodReadError extends Error {
  readonly reason: string | null
  readonly detail: string | null
  constructor(reason: string | null, detail: string | null) {
    super(reason ?? detail ?? '読み込めませんでした')
    this.name = 'PodReadError'
    this.reason = reason
    this.detail = detail
  }
}

/** What a failed read shows: a PodReadError as the adapter worded it, anything else as its own text. */
export function podReadFailure(error: unknown): PodReadFailure {
  if (error instanceof PodReadError) {
    return { reason: error.reason, detail: error.detail }
  }
  const text = error instanceof Error ? error.message.trim() : ''
  return { reason: null, detail: text.length > 0 ? text : null }
}

/** The link came back: into connected, or onto another connection (path or epoch) while connected. */
export function podLinkRenewed(previous: PodHostLink, next: PodHostLink): boolean {
  if (next.state !== 'connected') {
    return false
  }
  return (
    previous.state !== 'connected' ||
    previous.path !== next.path ||
    (previous.epoch ?? null) !== (next.epoch ?? null)
  )
}
