// The usage sheet's two ways to other logins: a quiet read of the ones unread or a few minutes old
// (or of every roster, while one is held) when the sheet opens, and a switch to one of them. A
// switch is checked against what the sheet shows now, right before it is sent: the stream is live
// and the provider's roster not held, the key is one of this connection and stream, the list is
// still at the revision the question was asked under, the login is listed, not in use and can be
// picked (its merged reading included), and the host takes this phone's switch for that provider.
// For Gemini, the host's own list is read first and must answer: what it says (who is in use and
// selected, which logins, where new chats run) moves the list, so a question asked before anything
// there changed is withdrawn rather than sent. It runs alone (not beside another switch or
// 今すぐ更新) and is said in the usage state while it runs, so every button can wait for it.
import { podUsageWantsStaleRead } from '../core/pod-usage-accounts'
import type {
  PodUsageProviderId,
  PodUsageState,
  PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  runPodAccountSwitch,
  type PodReadBack,
  type PodShownInUse
} from './rpc-pod-chat-account-switch'
import type { PodGeminiLogins, PodGeminiRead } from './rpc-pod-chat-usage-gemini'
import type { PodAccountRef, PodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import type { PodUsageListAnswer, PodUsageListReader } from './rpc-pod-chat-usage-read'
import type { PodUsageSentMark } from './rpc-pod-chat-usage-roster'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** The sheet's own read of other logins' stale usage waits this long after any read. */
export const POD_USAGE_STALE_READ_GAP_MS = 60_000
const READ_TIMEOUT_MS = 20_000

type Failure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

const failed = (reason: Failure): PodUsageSwitchOutcome => ({ status: 'failed', reason })

/** Gemini's own list read right before a switch failed: why, in a switch's words. */
function unread(read: Exclude<PodGeminiRead, 'ok'>): Failure {
  if (read === 'refused') {
    return 'refused'
  }
  if (read === 'unsupported' || read === 'unreadable') {
    return 'unsupported'
  }
  return read === 'connection-changed' ? 'gone' : 'offline'
}

/** Gemini's own list and the usage list say the same login in use (and selected, where the usage
 *  list says who is). */
function geminiAgrees(listed: AntigravityAccountState, wire: PodUsageWire): boolean {
  const roster =
    wire.rateLimits.antigravityAccounts.kind === 'ok'
      ? wire.rateLimits.antigravityAccounts.value
      : []
  const actives = roster.filter((entry) => entry.active)
  const active = actives.length === 1 ? actives[0].accountId : null
  if (listed.activeAccountId !== active) {
    return false
  }
  return (
    !roster.some((entry) => entry.selected !== undefined) ||
    listed.selectedAccountId === (roster.find((entry) => entry.selected)?.accountId ?? null)
  )
}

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
  mark: () => PodUsageSentMark
  /** The login the host uses for the provider by the roster in force (null: System default). */
  inUse: (provider: PodUsageProviderId) => string | null | undefined
  onSelected: (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => boolean
  onGeminiSelected: (state: AntigravityAccountState, sent: PodUsageSentMark) => boolean
}) {
  const { client, gemini, reader } = deps
  let switching: Promise<PodUsageSwitchOutcome> | null = null
  let staleReading = false

  /** After a switch (or one whose answer never came), what the host really uses, read once: for
   *  Gemini, its own list and then the usage list. */
  const readBack = async (provider: PodUsageProviderId): Promise<PodReadBack> => {
    const listed =
      provider === 'gemini' && (await gemini.readNow()) === 'ok' ? gemini.current().listed : null
    const googleRead = provider !== 'gemini' || listed !== null
    try {
      const answer = await reader.request({ refreshUsage: false }, READ_TIMEOUT_MS)
      if (!answer) {
        return { read: false, agree: true }
      }
      deps.takeList(answer)
      return { read: googleRead, agree: listed === null || geminiAgrees(listed, answer.wire) }
    } catch {
      // The stream still brings the change.
      return { read: false, agree: true }
    }
  }

  /** What the sheet shows right now allows this switch: the login it names, else why not. */
  const check = (
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number
  ): { ref: PodAccountRef; before: string | null | undefined } | PodUsageSwitchOutcome => {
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
      accounts.revision !== revision ||
      // The host's roster is being read again: nothing is sent on ground not yet known.
      accounts.held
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
    const active = accounts.list.find((each) => each.active)
    const before = active ? deps.keys.resolve(client.getGeneration?.(), active.key) : null
    return { ref, before: before?.accountId }
  }

  /** Who the host uses now by the roster the sheet shows (also where one login is left and the
   *  list closed): the login switched to, the one before, or another (or unknown). */
  const shownInUse = (
    provider: PodUsageProviderId,
    target: string | null,
    before: string | null | undefined
  ): PodShownInUse => {
    const inUse = deps.inUse(provider)
    return inUse === undefined
      ? 'other'
      : inUse === target
        ? 'target'
        : inUse === before
          ? 'before'
          : 'other'
  }

  const run = async (
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number
  ): Promise<PodUsageSwitchOutcome> => {
    if (provider === 'gemini') {
      // Who is in use or selected, which logins the host keeps and where new chats run may have
      // changed since the list was read: ask again, and switch only if that read came and the
      // sheet, moved by it, still allows it.
      const fresh = await gemini.readNow()
      if (fresh !== 'ok') {
        return failed(unread(fresh))
      }
    }
    const allowed = check(provider, accountKey, revision)
    if ('status' in allowed) {
      return allowed
    }
    return runPodAccountSwitch(
      {
        client,
        mark: deps.mark,
        readBack,
        onSelected: deps.onSelected,
        onGeminiSelected: deps.onGeminiSelected,
        shownInUse: () => shownInUse(provider, allowed.ref.accountId, allowed.before)
      },
      allowed.ref
    )
  }

  return {
    busy: () => switching !== null,
    /** The sheet opened: other logins unread or a few minutes old are read again, without forcing
     *  the providers (the host keeps its own minute between reads and any Retry-After), and so is
     *  every roster while one is held (a frame PodChat couldn't take or place). */
    readStaleUsage(): void {
      gemini.readSoon()
      const usage = deps.state().usage
      if (
        staleReading ||
        switching ||
        deps.refreshing() ||
        !deps.listening() ||
        client.getState() !== 'connected' ||
        Date.now() - reader.lastAt() < POD_USAGE_STALE_READ_GAP_MS ||
        !(
          podUsageWantsStaleRead(usage, Date.now()) ||
          (usage?.providers ?? []).some((provider) => provider.accounts?.held === true)
        )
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
