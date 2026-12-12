// A switch of the login the host uses for Claude, ChatGPT or Gemini, from the usage sheet. Claude's
// and ChatGPT's go through PodChat's own typed `accounts.selectClaude` / `accounts.selectCodex`
// (the host's own slot: the sheet lists no WSL login), Gemini's through the official typed
// `accounts.antigravitySelect` for the host's saved Google logins. Each is sent once: offline it
// fails at once rather than waiting for a reconnect, and an answer that never comes is reported as
// unknown (the host may have switched) and read back, never sent again. The host's answer is its
// roster right after the switch: on the connection and stream it was sent on, and where nothing
// moved that provider's roster since it was sent (a frame from the PC, a stream opened again), it
// moves the sheet's list at once; otherwise it is left for the read back. The read back that
// follows is newer still and moves the list too (a login removed or signed out meanwhile shows).
// 切り替えました is said only when the host's answer was taken and named the login, the read back
// (where it came) didn't say otherwise (for Gemini, its own list and the usage list agree), and the
// sheet shows the login in use. A refusal is said as one only when the read back came and shows
// the login in use before; anything else (an answer naming another login or not taken, a refusal
// after the host may have changed something, a lost answer, a read back that failed) is said as
// unknown. The host's own refusal text is never shown; the outcome carries PodChat's reason only.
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

/** What the sheet shows in use for the provider: the login switched to, the one in use before the
 *  switch, or another (or none). */
export type PodShownInUse = 'target' | 'before' | 'other'

/** What the read back after a switch found: whether every read it needs came, and whether they
 *  agree with each other (Gemini's own list and the usage list on who is in use and selected). */
export type PodReadBack = { read: boolean; agree: boolean }

export type PodAccountSwitchDeps = {
  client: RpcClient
  /** Marks the switch on the adapter's clock as it is sent. */
  mark: () => PodUsageSentMark
  /** The host's roster in a Claude or ChatGPT switch's answer, on the connection it was sent on:
   *  true when taken. */
  onSelected: (
    provider: 'claude' | 'chatgpt',
    roster: PodUsageRoster,
    sent: PodUsageSentMark
  ) => boolean
  /** Gemini's saved logins as the host listed them in its answer, on the connection it was sent
   *  on: true when taken. */
  onGeminiSelected: (state: AntigravityAccountState, sent: PodUsageSentMark) => boolean
  /** Reads the lists back once. Never throws. */
  readBack: (provider: PodUsageProviderId) => Promise<PodReadBack>
  shownInUse: () => PodShownInUse
}

/** The host's selection after a Claude or ChatGPT switch: its own slot's. */
function hostSelection(roster: PodUsageRoster): string | null {
  return roster.activeAccountIdsByRuntime
    ? roster.activeAccountIdsByRuntime.host
    : roster.activeAccountId
}

/** Sends the switch; true when the host's answer was taken and names the login now in use. */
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
    return (
      sameConnection() && deps.onGeminiSelected(state, sent) && state.activeAccountId === accountId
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
  return (
    sameConnection() &&
    deps.onSelected(ref.provider, roster, sent) &&
    hostSelection(roster) === accountId
  )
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
    const confirmed = await send(deps, ref, sameConnection)
    const back = await deps.readBack(ref.provider)
    return confirmed && sameConnection() && back.agree && deps.shownInUse() === 'target'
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
      // read back that came, agrees and shows the login in use before says nothing changed.
      const back = await deps.readBack(ref.provider)
      return sameConnection() && back.read && back.agree && deps.shownInUse() === 'before'
        ? failed('refused')
        : failed('unknown-result')
    }
    if (
      isRpcDeliveryUnknown(error) ||
      error instanceof RpcIncompatibleReplyError ||
      !sameConnection()
    ) {
      await deps.readBack(ref.provider)
      return failed('unknown-result')
    }
    // Refused before it was sent: the link was down.
    return failed('offline')
  }
}
