// A switch of the login the host uses for Claude, ChatGPT or Gemini, from the usage sheet. Claude's
// and ChatGPT's go through PodChat's own typed `accounts.selectClaude` / `accounts.selectCodex`
// (the host's own slot: the sheet lists no WSL login), Gemini's through the official typed
// `accounts.antigravitySelect` for the host's saved Google logins. Each is sent once: offline it
// fails at once rather than waiting for a reconnect, and an answer that never comes is reported as
// unknown (the host may have switched) and read back, never sent again. The host's own refusal
// text is never shown; the outcome carries PodChat's reason only.
import * as z from 'zod'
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

/** How long a Claude or ChatGPT switch may take before its result is unknown. */
export const POD_ACCOUNT_SWITCH_TIMEOUT_MS = 30_000

// The host answers with its new roster; only the selection is read (the next snapshot brings the
// rest, with the usage).
const SelectedSchema = z.object({
  activeAccountId: z.string().min(1).nullable(),
  activeAccountIdsByRuntime: z
    .object({ host: z.string().min(1).nullable() })
    .optional()
    .catch(undefined)
})

export const podAccountSelectClaude = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.account-select-claude',
    method: 'accounts.selectClaude',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-account-selected', SelectedSchema)
  })
)

export const podAccountSelectCodex = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod-chat.account-select-codex',
    method: 'accounts.selectCodex',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('pod-chat-account-selected', SelectedSchema)
  })
)

type Failure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

const failed = (reason: Failure): PodUsageSwitchOutcome => ({ status: 'failed', reason })

export type PodAccountSwitchDeps = {
  client: RpcClient
  /** Reads the lists back once, after any answer or after one that never came; never throws. */
  readBack: (provider: PodUsageProviderId) => Promise<void>
  /** Gemini's saved logins as the host listed them in its answer. */
  onGeminiSelected: (state: AntigravityAccountState) => void
}

/** The host's selection after a Claude or ChatGPT switch: its own slot's. */
function hostSelection(selected: z.output<typeof SelectedSchema>): string | null {
  return selected.activeAccountIdsByRuntime
    ? selected.activeAccountIdsByRuntime.host
    : selected.activeAccountId
}

async function send(deps: PodAccountSwitchDeps, ref: PodAccountRef): Promise<boolean> {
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
    deps.onGeminiSelected(state)
    return state.selectedAccountId === accountId || state.activeAccountId === accountId
  }
  const options = { timeoutMs: POD_ACCOUNT_SWITCH_TIMEOUT_MS, failWhenDisconnected: true }
  const selected =
    ref.provider === 'claude'
      ? podAccountSelectClaude.interpret(
          await podAccountSelectClaude.request(client, { accountId }, options)
        )
      : podAccountSelectCodex.interpret(
          await podAccountSelectCodex.request(client, { accountId }, options)
        )
  return hostSelection(selected) === accountId
}

/** One switch, start to end: sent once, its answer checked, the lists read back. */
export async function runPodAccountSwitch(
  deps: PodAccountSwitchDeps,
  ref: PodAccountRef
): Promise<PodUsageSwitchOutcome> {
  const { client } = deps
  const generation = client.getGeneration?.()
  try {
    const confirmed = await send(deps, ref)
    // Read back on the connection there is now: it shows what the host really uses.
    await deps.readBack(ref.provider)
    return confirmed && client.getGeneration?.() === generation
      ? { status: 'ok' }
      : failed('unknown-result')
  } catch (error) {
    if (error instanceof RangeError) {
      return failed('unsupported')
    }
    if (error instanceof RpcRefusedError) {
      return failed(error.code === 'method_not_found' ? 'unsupported' : 'refused')
    }
    if (
      isRpcDeliveryUnknown(error) ||
      error instanceof RpcIncompatibleReplyError ||
      client.getGeneration?.() !== generation
    ) {
      await deps.readBack(ref.provider)
      return failed('unknown-result')
    }
    // Refused before it was sent: the link was down.
    return failed('offline')
  }
}
