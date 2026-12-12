// The usage sheet's two ways to other logins: a quiet read of the ones unread or a few minutes old
// when the sheet opens, and a switch to one of them. A switch is checked against what the sheet
// shows now, right before it is sent: the stream is live and its roster trusted, the key is one of
// this connection and stream, the list is still at the revision the question was asked under, the
// login is listed, not in use and can be picked (its merged reading included), and the host takes
// this phone's switch for that provider (for Gemini, the host is asked again first). It runs alone
// (not beside another switch or 今すぐ更新) and is said in the usage state while it runs, so every
// button can wait for it.
import { podUsageWantsStaleRead } from '../core/pod-usage-accounts'
import type {
  PodUsageProviderId,
  PodUsageState,
  PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { runPodAccountSwitch, type PodShownInUse } from './rpc-pod-chat-account-switch'
import type { PodGeminiLogins } from './rpc-pod-chat-usage-gemini'
import type { PodAccountRef, PodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import type { PodUsageListAnswer, PodUsageListReader } from './rpc-pod-chat-usage-read'
import type { PodUsageRoster } from './rpc-pod-chat-usage-wire'

/** The sheet's own read of other logins' stale usage waits this long after any read. */
export const POD_USAGE_STALE_READ_GAP_MS = 60_000
const READ_TIMEOUT_MS = 20_000

type Failure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

const failed = (reason: Failure): PodUsageSwitchOutcome => ({ status: 'failed', reason })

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
  /** A list's answer; `keepRosterOf`: a provider whose switch the host confirmed. */
  takeList: (answer: PodUsageListAnswer, keepRosterOf?: PodUsageProviderId) => void
  onSelected: (provider: 'claude' | 'chatgpt', roster: PodUsageRoster) => void
  onGeminiSelected: (state: AntigravityAccountState) => void
}) {
  const { client, gemini, reader } = deps
  let switching: Promise<PodUsageSwitchOutcome> | null = null
  let staleReading = false

  /** After a switch (or one whose answer never came), what the host really uses, read once. */
  const readBack = async (provider: PodUsageProviderId, confirmed: boolean) => {
    if (provider === 'gemini') {
      await gemini.readNow()
    }
    try {
      const answer = await reader.request({ refreshUsage: false }, READ_TIMEOUT_MS)
      if (answer) {
        deps.takeList(answer, confirmed ? provider : undefined)
      }
    } catch {
      // The stream still brings the change.
    }
  }

  /** What the sheet shows right now allows this switch: the login it names, else why not. */
  const check = (
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number
  ): { ref: PodAccountRef; before: string | null } | PodUsageSwitchOutcome => {
    const state = deps.state()
    if (client.getState() !== 'connected' || !state.live) {
      return failed('offline')
    }
    const ref = deps.keys.resolve(client.getGeneration?.(), accountKey)
    const accounts = state.usage?.providers.find((each) => each.id === provider)?.accounts
    const account = accounts?.list.find((each) => each.key === accountKey)
    if (
      !ref ||
      ref.provider !== provider ||
      !accounts ||
      !account ||
      accounts.revision !== revision
    ) {
      return failed('gone')
    }
    if (account.active) {
      return { status: 'ok' }
    }
    if (account.blocked === 'needs-sign-in') {
      return failed('needs-sign-in')
    }
    if (
      account.blocked !== null ||
      !accounts.switchable ||
      (provider === 'gemini' && !gemini.current().switchable)
    ) {
      return failed('unsupported')
    }
    return { ref, before: accounts.list.find((each) => each.active)?.key ?? null }
  }

  const shownInUse = (
    provider: PodUsageProviderId,
    accountKey: string,
    before: string | null
  ): PodShownInUse => {
    const inUse = deps
      .state()
      .usage?.providers.find((each) => each.id === provider)
      ?.accounts?.list.find((each) => each.active)?.key
    return inUse === accountKey
      ? 'target'
      : inUse !== undefined && inUse === before
        ? 'before'
        : 'other'
  }

  const run = async (
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number
  ): Promise<PodUsageSwitchOutcome> => {
    if (provider === 'gemini') {
      // Where new chats run, and which logins the host keeps, may have changed since the list was
      // read: ask again, and switch only if the sheet still allows it.
      await gemini.readNow()
    }
    const allowed = check(provider, accountKey, revision)
    if ('status' in allowed) {
      return allowed
    }
    return runPodAccountSwitch(
      {
        client,
        readBack,
        onSelected: deps.onSelected,
        onGeminiSelected: deps.onGeminiSelected,
        shownInUse: () => shownInUse(provider, accountKey, allowed.before)
      },
      allowed.ref
    )
  }

  return {
    busy: () => switching !== null,
    /** The sheet opened: other logins unread or a few minutes old are read again, without forcing
     *  the providers (the host keeps its own minute between reads and any Retry-After). */
    readStaleUsage(): void {
      gemini.readSoon()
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
      accountKey: string,
      revision: number
    ): Promise<PodUsageSwitchOutcome> {
      if (switching || deps.refreshing()) {
        return Promise.resolve(failed('busy'))
      }
      const allowed = check(provider, accountKey, revision)
      if ('status' in allowed) {
        return Promise.resolve(allowed)
      }
      deps.emit({ switching: { provider, accountKey } })
      switching = run(provider, accountKey, revision).finally(() => {
        switching = null
        deps.emit({ switching: null })
      })
      return switching
    }
  }
}
