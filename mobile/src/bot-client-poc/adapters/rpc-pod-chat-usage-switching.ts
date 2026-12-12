// The usage sheet's two ways to other logins: a quiet read of the ones unread or a few minutes old
// when the sheet opens, and a switch to one of them. A switch is checked against what the sheet
// shows now (a key of this connection, a login the host still lists, one that can be picked), runs
// alone (not beside another switch or 今すぐ更新, and only while the stream is live), and is said
// in the usage state while it runs, so every button can wait for it.
import { podUsageWantsStaleRead } from '../core/pod-usage-accounts'
import type {
  PodUsageProviderId,
  PodUsageState,
  PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { runPodAccountSwitch } from './rpc-pod-chat-account-switch'
import type { PodGeminiLogins } from './rpc-pod-chat-usage-gemini'
import type { PodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import type { PodUsageListAnswer, PodUsageListReader } from './rpc-pod-chat-usage-read'

/** The sheet's own read of other logins' stale usage waits this long after any read. */
export const POD_USAGE_STALE_READ_GAP_MS = 60_000
const READ_TIMEOUT_MS = 20_000

const failed = (
  reason: Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']
): Promise<PodUsageSwitchOutcome> => Promise.resolve({ status: 'failed', reason })

export function createPodUsageSwitching(deps: {
  client: RpcClient
  keys: PodUsageAccountKeys
  gemini: PodGeminiLogins
  reader: PodUsageListReader
  state: () => PodUsageState
  emit: (next: Partial<PodUsageState>) => void
  /** 今すぐ更新 is on its way. */
  refreshing: () => boolean
  /** A screen listens. */
  listening: () => boolean
  takeList: (answer: PodUsageListAnswer) => void
}) {
  const { client, gemini, reader } = deps
  let switching: Promise<PodUsageSwitchOutcome> | null = null
  let staleReading = false

  /** After a switch (or one whose answer never came), what the host really uses, read once. */
  const readBack = async (provider: PodUsageProviderId) => {
    if (provider === 'gemini') {
      await gemini.readNow()
    }
    try {
      const answer = await reader.request({ refreshUsage: false }, READ_TIMEOUT_MS)
      if (answer) {
        deps.takeList(answer)
      }
    } catch {
      // The stream still brings the change.
    }
  }

  return {
    busy: () => switching !== null,
    /** The sheet opened: other logins unread or a few minutes old are read again, without forcing
     *  the providers (the host keeps its own minute between reads and any Retry-After). */
    readStaleUsage(): void {
      if (
        staleReading ||
        switching ||
        deps.refreshing() ||
        !deps.listening() ||
        client.getState() !== 'connected' ||
        Date.now() - reader.lastAt() < POD_USAGE_STALE_READ_GAP_MS ||
        !podUsageWantsStaleRead(deps.state().usage, Date.now())
      ) {
        return
      }
      staleReading = true
      void reader
        .request({ refreshUsage: false, refreshStaleUsage: true }, READ_TIMEOUT_MS)
        .then((answer) => {
          if (answer) {
            deps.takeList(answer)
          }
        })
        .catch(() => {})
        .finally(() => {
          staleReading = false
        })
    },
    switchUsageAccount(
      provider: PodUsageProviderId,
      accountKey: string
    ): Promise<PodUsageSwitchOutcome> {
      const state = deps.state()
      if (switching || deps.refreshing()) {
        return failed('busy')
      }
      if (client.getState() !== 'connected' || !state.live) {
        return failed('offline')
      }
      const ref = deps.keys.resolve(client.getGeneration?.(), accountKey)
      const accounts = state.usage?.providers.find((each) => each.id === provider)?.accounts
      const account = accounts?.list.find((each) => each.key === accountKey)
      if (!ref || ref.provider !== provider || !accounts || !account) {
        return failed('gone')
      }
      if (account.active) {
        return Promise.resolve({ status: 'ok' })
      }
      if (account.blocked === 'needs-sign-in') {
        return failed('needs-sign-in')
      }
      if (account.blocked !== null || !accounts.switchable) {
        return failed('unsupported')
      }
      deps.emit({ switching: { provider, accountKey } })
      switching = runPodAccountSwitch(
        { client, readBack, onGeminiSelected: (selected) => gemini.replace(selected) },
        ref
      ).finally(() => {
        switching = null
        deps.emit({ switching: null })
      })
      return switching
    }
  }
}
