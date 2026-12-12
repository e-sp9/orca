// A switch of the login the host uses for Claude, ChatGPT or Gemini, from the usage sheet. Claude's
// and ChatGPT's go through PodChat's own typed `accounts.selectClaude` / `accounts.selectCodex`
// (the host's own slot: the sheet lists no WSL login), Gemini's through the official typed
// `accounts.antigravitySelect` for the host's saved Google logins. Each is sent once: offline it
// fails at once rather than waiting for a reconnect, and an answer that never comes is reported as
// unknown (the host may have switched) and read back, never sent again. The host's answer is its
// roster right after the switch: on the connection and stream it was sent on, and where nothing
// moved that provider's roster since it was sent (a frame from the PC, a stream opened again), it
// moves the sheet's list at once; otherwise it is left for the read back. The read back that
// follows is newer still and moves the list too (a login removed or signed out meanwhile shows);
// while the list is still held after it, it is read back once more.
// Whether the host's answer moved the list and whether the switch is known to have happened are
// told apart. 切り替えました is said only when the answer came on the connection and stream it was
// sent on and names the login (for Gemini, selected for new launches too where they put it back),
// the read back (where it came) didn't say otherwise (for Gemini, its own list and the usage list
// agree; where new launches put the selected login back, both came and both name it selected), the
// list isn't held, and since the switch was sent the rosters only ever went from the login before
// to the one switched to, with that login signed in as it was, and no answer asked since named it
// signed in as someone else, taken or not (rpc-pod-chat-usage-watch): a frame naming it before the
// answer does is fine. A refusal is said
// as one only when the read back came, the list isn't held and nothing moved: the login before
// still in use (for Gemini, the same one selected). Anything else (an answer naming another login,
// a refusal after the host may have changed something, a lost answer, a read back that failed
// while the list is held) is said as unknown. The host's own refusal text is never shown; the
// outcome carries PodChat's reason only.
import { ANTIGRAVITY_ACCOUNT_ACTION_TIMEOUT_MS } from '../../../../src/shared/agent-accounts/antigravity/antigravity-account-types'
import {
  ANTIGRAVITY_HOST_TARGET,
  selectAntigravityAccount,
  type AntigravityAccountState
} from '../../accounts/provider-account-operations'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { RpcIncompatibleReplyError } from '../../transport/rpc/rpc-incompatible-reply-error'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { RpcRefusedError } from '../../transport/rpc/rpc-refused-error'
import type { PodUsageProviderId, PodUsageSwitchOutcome } from '../core/pod-usage-model'
import type { PodAccountRef } from './rpc-pod-chat-usage-keys'
import type { PodUsageSentMark } from './rpc-pod-chat-usage-roster'
import type { PodSwitchVerdict } from './rpc-pod-chat-usage-watch'
import { PodUsageRosterSchema, type PodUsageRoster } from './rpc-pod-chat-usage-wire'

/** How long a Claude or ChatGPT switch may take before its result is unknown. */
export const POD_ACCOUNT_SWITCH_TIMEOUT_MS = 30_000

export const podAccountSelectClaude = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.account-select-claude',
    method: 'accounts.selectClaude',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-account-selected', PodUsageRosterSchema)
  })
)

export const podAccountSelectCodex = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.account-select-codex',
    method: 'accounts.selectCodex',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-account-selected', PodUsageRosterSchema)
  })
)

type Failure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

const failed = (reason: Failure): PodUsageSwitchOutcome => ({ status: 'failed', reason })

/** What the read back after a switch found: whether every read it needs came, whether they agree
 *  with each other (Gemini's own list and the usage list on who is in use and selected), and
 *  whether they show the login switched to selected where Gemini's new launches put the selected
 *  one back (both came, and both name it; true elsewhere). */
export type PodReadBack = { read: boolean; agree: boolean; selects: boolean }

export type PodAccountSwitchDeps = {
  client: RpcClient
  /** Marks the switch on the adapter's clock as it is sent, and starts watching the rosters. */
  mark: () => PodUsageSentMark
  /** The stream there is now. */
  stream: () => number
  /** The host's roster in a Claude or ChatGPT switch's answer, on the connection it was sent on:
   *  shown where nothing moved the provider since. */
  onSelected: (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => void
  /** Gemini's saved logins as the host listed them in its answer, on the connection it was sent
   *  on. */
  onGeminiSelected: (state: AntigravityAccountState, sent: PodUsageSentMark) => void
  /** Reads the lists back once, after a switch to `target`. Never throws. */
  readBack: (provider: PodUsageProviderId, target: string | null) => Promise<PodReadBack>
  /** The provider's list is held: nothing is known of it until a read after what holds it. */
  held: () => boolean
  /** Where the switch stands by the rosters as shown, and what they said since it was sent. */
  verdict: () => PodSwitchVerdict
}

/** The host's selection after a Claude or ChatGPT switch: its own slot's. */
function hostSelection(roster: PodUsageRoster): string | null {
  return roster.activeAccountIdsByRuntime
    ? roster.activeAccountIdsByRuntime.host
    : roster.activeAccountId
}

/** Sends the switch; true when the host's answer came on the connection and stream it was sent
 *  on and names the login now in use (for Gemini, also selected where new launches put it back). */
async function send(
  deps: PodAccountSwitchDeps,
  ref: PodAccountRef,
  sameConnection: () => boolean
): Promise<boolean> {
  const { client } = deps
  const accountId = ref.accountId
  if (ref.provider === 'gemini') {
    if (accountId === null) {
      throw new RangeError('Gemini has no System default to switch to')
    }
    const sent = deps.mark()
    // Reading agy's login may raise a keychain prompt on the PC; the official screens wait as long.
    const state = selectAntigravityAccount.interpret(
      await selectAntigravityAccount.request(
        client,
        { target: ANTIGRAVITY_HOST_TARGET, accountId },
        { timeoutMs: ANTIGRAVITY_ACCOUNT_ACTION_TIMEOUT_MS, failWhenDisconnected: true }
      )
    )
    if (!sameConnection()) {
      return false
    }
    deps.onGeminiSelected(state, sent)
    return (
      sent.stream === deps.stream() &&
      state.activeAccountId === accountId &&
      (state.restoresSelectionAtLaunch !== true || state.selectedAccountId === accountId)
    )
  }
  const options = { timeoutMs: POD_ACCOUNT_SWITCH_TIMEOUT_MS, failWhenDisconnected: true }
  const sent = deps.mark()
  const roster =
    ref.provider === 'claude'
      ? podAccountSelectClaude.interpret(
          await podAccountSelectClaude.request(client, { accountId }, options)
        )
      : podAccountSelectCodex.interpret(
          await podAccountSelectCodex.request(client, { accountId }, options)
        )
  if (!sameConnection()) {
    return false
  }
  deps.onSelected(ref.provider, roster, sent)
  return sent.stream === deps.stream() && hostSelection(roster) === accountId
}

/** The lists read back, and once more while the list is still held after that (asked after what
 *  holds it). */
async function readBackSettled(
  deps: PodAccountSwitchDeps,
  ref: PodAccountRef
): Promise<PodReadBack> {
  const back = await deps.readBack(ref.provider, ref.accountId)
  return deps.held() ? deps.readBack(ref.provider, ref.accountId) : back
}

/** One switch, start to end: sent once, its answer taken, the lists read back. */
export async function runPodAccountSwitch(
  deps: PodAccountSwitchDeps,
  ref: PodAccountRef
): Promise<PodUsageSwitchOutcome> {
  const { client } = deps
  const generation = client.getGeneration?.()
  const sameConnection = () => client.getGeneration?.() === generation
  try {
    const named = await send(deps, ref, sameConnection)
    const back = await readBackSettled(deps, ref)
    return named &&
      sameConnection() &&
      back.agree &&
      back.selects &&
      !deps.held() &&
      deps.verdict() === 'target'
      ? { status: 'ok' }
      : failed('unknown-result')
  } catch (error) {
    if (error instanceof RangeError) {
      return failed('unsupported')
    }
    if (error instanceof RpcRefusedError) {
      if (error.code === 'method_not_found') {
        return failed('unsupported')
      }
      // A host may refuse after it changed the login (Gemini's writes agy's login first): only a
      // read back that came, agrees and shows nothing moved says nothing changed.
      const back = await readBackSettled(deps, ref)
      return sameConnection() &&
        back.read &&
        back.agree &&
        !deps.held() &&
        deps.verdict() === 'before'
        ? failed('refused')
        : failed('unknown-result')
    }
    if (
      isRpcDeliveryUnknown(error) ||
      error instanceof RpcIncompatibleReplyError ||
      !sameConnection()
    ) {
      await deps.readBack(ref.provider, ref.accountId)
      return failed('unknown-result')
    }
    // Refused before it was sent: the link was down.
    return failed('offline')
  }
}
