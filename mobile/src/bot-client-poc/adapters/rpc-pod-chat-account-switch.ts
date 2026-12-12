// A switch of the login the host uses for Claude, ChatGPT or Gemini, from the usage sheet. Claude's
// and ChatGPT's go through PodChat's own typed `accounts.selectClaude` / `accounts.selectCodex`
// (the host's own slot: the sheet lists no WSL login), Gemini's through the official typed
// `accounts.antigravitySelect` for the host's saved Google logins. Each is sent once: offline it
// fails at once rather than waiting for a reconnect, and an answer that never comes is reported as
// unknown (the host may have switched) and read back, never sent again. The host's answer is its
// roster right after the switch: on the connection it was sent on, it moves the sheet's list at
// once, and the read back that follows brings the numbers without moving it back. 切り替えました
// is said only when the host's answer named the login and the sheet shows it in use; anything else
// (an answer naming another login, a refusal after the host may have changed something, a lost
// answer) is read back once and said as unknown unless nothing changed. The host's own refusal
// text is never shown; the outcome carries PodChat's reason only.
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

export type PodAccountSwitchDeps = {
  client: RpcClient
  /** The host's roster in a Claude or ChatGPT switch's answer, on the connection it was sent on. */
  onSelected: (provider: 'claude' | 'chatgpt', roster: PodUsageRoster) => void
  /** Gemini's saved logins as the host listed them in its answer, on the connection it was sent
   *  on. */
  onGeminiSelected: (state: AntigravityAccountState) => void
  /** Reads the lists back once; `confirmed`: the host's answer named the login, so the read brings
   *  numbers and leaves who is in use as the answer put it. Never throws. */
  readBack: (provider: PodUsageProviderId, confirmed: boolean) => Promise<void>
  shownInUse: () => PodShownInUse
}

/** The host's selection after a Claude or ChatGPT switch: its own slot's. */
function hostSelection(roster: PodUsageRoster): string | null {
  return roster.activeAccountIdsByRuntime
    ? roster.activeAccountIdsByRuntime.host
    : roster.activeAccountId
}

/** Sends the switch; true when the host's answer names the login as the one now in use. */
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
    deps.onGeminiSelected(state)
    return state.activeAccountId === accountId
  }
  const options = { timeoutMs: POD_ACCOUNT_SWITCH_TIMEOUT_MS, failWhenDisconnected: true }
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
  deps.onSelected(ref.provider, roster)
  return hostSelection(roster) === accountId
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
    await deps.readBack(ref.provider, confirmed && sameConnection())
    return confirmed && sameConnection() && deps.shownInUse() === 'target'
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
      // A host may refuse after it changed the login (Gemini's writes agy's login first): what
      // the host uses now decides between a refusal and an unknown result.
      await deps.readBack(ref.provider, false)
      return sameConnection() && deps.shownInUse() === 'before'
        ? failed('refused')
        : failed('unknown-result')
    }
    if (
      isRpcDeliveryUnknown(error) ||
      error instanceof RpcIncompatibleReplyError ||
      !sameConnection()
    ) {
      await deps.readBack(ref.provider, false)
      return failed('unknown-result')
    }
    // Refused before it was sent: the link was down.
    return failed('offline')
  }
}
