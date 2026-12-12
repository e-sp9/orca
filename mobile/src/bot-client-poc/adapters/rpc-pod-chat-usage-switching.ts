// The usage sheet's two ways to other logins: a quiet read of the ones unread or a few minutes old
// (or of every roster, while one is held; at once, while a held list is read again by nothing on
// its own) when the sheet opens, and a switch to one of them. A switch is checked against what the
// sheet shows now, right before it is sent: the stream is live and the provider's roster not held,
// the key is one of this connection and stream, the list is still at the revision the question was
// asked under, the login is listed, not in use and can be picked (its merged reading included), and
// the host takes this phone's switch for that provider. For Gemini, the host's own list is read
// first and must answer: what it says (who is in use and selected, which logins, whether new chats
// run on agy) moves the list's revision, so a question asked before anything there changed is
// withdrawn rather than sent. For Claude's or ChatGPT's System default, which the host saves
// without asking whether anyone is signed in there, the usage list is read first on the same
// stream and taken, and must itself say someone is; the sheet, moved by it, is checked again. A
// read that fails, comes on another stream or connection, or finds nobody there sends nothing.
// It runs alone (not beside another switch or 今すぐ更新) and is said in the usage state while it
// runs, so every button can wait for it.
import { podUsageWantsStaleRead } from '../core/pod-usage-accounts'
import type {
  PodUsageProviderId,
  PodUsageState,
  PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { runPodAccountSwitch, type PodReadBack } from './rpc-pod-chat-account-switch'
import type { PodGeminiLogins, PodGeminiRead } from './rpc-pod-chat-usage-gemini'
import type { PodAccountRef, PodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import {
  podUsageFailureReason,
  type PodUsageListAnswer,
  type PodUsageListReader
} from './rpc-pod-chat-usage-read'
import type { PodUsageSentMark } from './rpc-pod-chat-usage-roster'
import { podSystemSignedIn, type PodClaudeSystemSignIn } from './rpc-pod-chat-usage-signin'
import type { PodSwitchVerdict } from './rpc-pod-chat-usage-watch'
import type { PodUsageRoster, PodUsageWire } from './rpc-pod-chat-usage-wire'

/** The sheet's own read of other logins' stale usage waits this long after any read. */
export const POD_USAGE_STALE_READ_GAP_MS = 60_000
const READ_TIMEOUT_MS = 20_000

type Failure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

const failed = (reason: Failure): PodUsageSwitchOutcome => ({ status: 'failed', reason })

/** A list read right before a switch (Gemini's own, or the usage list) failed: why, in a switch's
 *  words. */
function unread(read: Exclude<PodGeminiRead, 'ok'>): Failure {
  if (read === 'refused') {
    return 'refused'
  }
  if (read === 'unsupported' || read === 'unreadable') {
    return 'unsupported'
  }
  return read === 'connection-changed' ? 'gone' : 'offline'
}

/** The login the usage list says new launches use; undefined where it says nobody is (an older
 *  host leaves `selected` out of every row). */
function selectedIn(wire: PodUsageWire): string | null | undefined {
  const roster =
    wire.rateLimits.antigravityAccounts.kind === 'ok'
      ? wire.rateLimits.antigravityAccounts.value
      : []
  return roster.some((entry) => entry.selected !== undefined)
    ? (roster.find((entry) => entry.selected)?.accountId ?? null)
    : undefined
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
  /** Takes a list's answer: false when it was asked on another stream. */
  takeList: (answer: PodUsageListAnswer) => boolean
  /** What was read of Claude's System default on this connection. */
  claudeSignIn: PodClaudeSystemSignIn
  /** A switch being sent to `target` (from `before`): its mark, and the rosters watched. */
  mark: (
    provider: PodUsageProviderId,
    target: string | null,
    before: string | null | undefined
  ) => PodUsageSentMark
  /** The switch is done: the rosters are no longer watched. */
  unwatch: () => void
  stream: () => number
  /** The provider's list is held; with no provider, some list is held by more than the stream
   *  opening (a frame PodChat couldn't take or place). */
  held: (provider?: PodUsageProviderId) => boolean
  verdict: () => PodSwitchVerdict
  /** One plain list asked now for a held list nothing reads again on its own. */
  recheck: () => void
  /** A read or a switch started or ended: what the sheet says of a held list may have changed. */
  readsMoved: () => void
  onSelected: (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => void
  onGeminiSelected: (state: AntigravityAccountState, sent: PodUsageSentMark) => void
}) {
  const { client, gemini, reader } = deps
  let switching: Promise<PodUsageSwitchOutcome> | null = null
  let staleReading = false

  /** After a switch (or one whose answer never came), what the host really uses, read once: for
   *  Gemini, its own list and then the usage list. Where Gemini's new launches put the selected
   *  login back, both must come and both name `target` selected for the switch to be known. */
  const readBack = async (
    provider: PodUsageProviderId,
    target: string | null
  ): Promise<PodReadBack> => {
    const listed =
      provider === 'gemini' && (await gemini.readNow()) === 'ok' ? gemini.current().listed : null
    const googleRead = provider !== 'gemini' || listed !== null
    // Where the host's list (read now, else the switch's own answer) says new launches put it back.
    const restores = () =>
      provider === 'gemini' && gemini.current().listed?.restoresSelectionAtLaunch === true
    try {
      const answer = await reader.request({ refreshUsage: false }, READ_TIMEOUT_MS)
      if (!answer || !deps.takeList(answer)) {
        return { read: false, agree: true, selects: !restores() }
      }
      return {
        read: googleRead,
        agree: listed === null || geminiAgrees(listed, answer.wire),
        selects:
          !restores() ||
          (listed !== null &&
            listed.selectedAccountId === target &&
            selectedIn(answer.wire) === target)
      }
    } catch {
      // The stream still brings the change.
      return { read: false, agree: true, selects: !restores() }
    }
  }

  /** Right before a switch to Claude's or ChatGPT's System default, which the host saves without
   *  asking whether anyone is signed in there: the usage list read now and taken on the stream it
   *  was asked on, which must itself name someone signed in there (for Claude, by what was read on
   *  this connection, that answer included). Null where it allows the switch; the sheet, moved by
   *  it, is checked again after. */
  const readSystemFirst = async (provider: 'claude' | 'chatgpt'): Promise<Failure | null> => {
    try {
      const answer = await reader.request({ refreshUsage: false }, READ_TIMEOUT_MS)
      if (!answer || !deps.takeList(answer)) {
        return 'gone'
      }
      const generation = client.getGeneration?.()
      return podSystemSignedIn(provider, answer.wire, deps.claudeSignIn, generation)
        ? null
        : 'needs-sign-in'
    } catch (error) {
      return unread(podUsageFailureReason(error, client.getState() === 'connected'))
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

  const run = async (
    provider: PodUsageProviderId,
    accountKey: string,
    revision: number,
    ref: PodAccountRef
  ): Promise<PodUsageSwitchOutcome> => {
    // What the host doesn't check itself may have changed since the list was read: ask again, and
    // switch only if that read came and the sheet, moved by it, still allows it. For Gemini, who
    // is in use or selected, which logins the host keeps and where new chats run; for Claude's or
    // ChatGPT's System default, whether anyone is signed in there.
    if (ref.provider === 'gemini') {
      const fresh = await gemini.readNow()
      if (fresh !== 'ok') {
        return failed(unread(fresh))
      }
    } else if (ref.accountId === null) {
      const vouched = await readSystemFirst(ref.provider)
      if (vouched !== null) {
        return failed(vouched)
      }
    }
    const allowed = check(provider, accountKey, revision)
    if ('status' in allowed) {
      return allowed
    }
    try {
      return await runPodAccountSwitch(
        {
          client,
          mark: () => deps.mark(provider, allowed.ref.accountId, allowed.before),
          stream: deps.stream,
          readBack,
          onSelected: deps.onSelected,
          onGeminiSelected: deps.onGeminiSelected,
          held: () => deps.held(provider),
          verdict: deps.verdict
        },
        allowed.ref
      )
    } finally {
      deps.unwatch()
    }
  }

  return {
    busy: () => switching !== null,
    /** The sheet's own read is on its way. */
    reading: () => staleReading,
    /** The sheet opened: other logins unread or a few minutes old are read again, without forcing
     *  the providers (the host keeps its own minute between reads and any Retry-After), and so is
     *  every roster while one is held (a frame PodChat couldn't take or place). A held list that
     *  nothing reads again on its own (its read failed) is read at once with a plain list. */
    readStaleUsage(): void {
      gemini.readSoon()
      const usage = deps.state().usage
      if (
        staleReading ||
        switching ||
        deps.refreshing() ||
        !deps.listening() ||
        client.getState() !== 'connected'
      ) {
        return
      }
      if ((usage?.providers ?? []).some((provider) => provider.accounts?.checkFailed === true)) {
        deps.recheck()
        return
      }
      if (
        Date.now() - reader.lastAt() < POD_USAGE_STALE_READ_GAP_MS ||
        !(podUsageWantsStaleRead(usage, Date.now()) || deps.held())
      ) {
        return
      }
      staleReading = true
      deps.readsMoved()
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
          deps.readsMoved()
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
      switching = run(provider, accountKey, revision, allowed.ref).finally(() => {
        switching = null
        deps.emit({ switching: null })
        deps.readsMoved()
      })
      deps.readsMoved()
      return switching
    }
  }
}
