// The host's saved Google logins for Gemini's account list, read through the official typed
// `accounts.antigravityList` (the host's own, `{ runtime: 'host' }`) only on a host that takes a
// phone's switch of them, and only once a snapshot shows two or more: a host with one or none never
// gets the request. Read again when a snapshot lists other logins than the last read did, at most
// every half minute; a failed read keeps the last list. A switch's own answer replaces the list,
// and a read asked before it never writes over it.
import {
  ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY
} from '../../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import {
  ANTIGRAVITY_HOST_TARGET,
  listAntigravityAccounts,
  type AntigravityAccountState
} from '../../accounts/provider-account-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PodUsageWire } from './rpc-pod-chat-usage-wire'

export const POD_GEMINI_LIST_GAP_MS = 30_000
const LIST_TIMEOUT_MS = 20_000

type Timer = ReturnType<typeof setTimeout>

function sameLogins(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length && [...left].sort().join('\n') === [...right].sort().join('\n')
  )
}

export function createPodGeminiLogins(
  client: RpcClient,
  capabilities: () => readonly string[],
  onChange: () => void
) {
  let listed: AntigravityAccountState | null = null
  /** The connection the list was read on. */
  let listedOn: unknown = Symbol('none')
  let reading: Promise<void> | null = null
  let lastAt = -Infinity
  let timer: Timer | null = null
  /** Moves with each switch's answer, so a read asked before it is dropped. */
  let replaced = 0

  const supported = () => {
    const known = capabilities()
    return (
      known.includes(ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY) &&
      known.includes(PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY)
    )
  }

  const own = () => (listed && listedOn === client.getGeneration?.() ? listed : null)

  const read = (): Promise<void> => {
    if (reading) {
      return reading
    }
    if (!supported() || client.getState() !== 'connected') {
      return Promise.resolve()
    }
    lastAt = Date.now()
    const generation = client.getGeneration?.()
    const asked = replaced
    reading = listAntigravityAccounts
      .request(client, ANTIGRAVITY_HOST_TARGET, {
        timeoutMs: LIST_TIMEOUT_MS,
        failWhenDisconnected: true
      })
      .then((reply) => {
        if (generation === client.getGeneration?.() && asked === replaced) {
          listed = listAntigravityAccounts.interpret(reply)
          listedOn = generation
          onChange()
        }
      })
      .catch(() => {})
      .finally(() => {
        reading = null
      })
    return reading
  }

  const readSoon = () => {
    const wait = lastAt + POD_GEMINI_LIST_GAP_MS - Date.now()
    if (wait <= 0) {
      void read()
    } else if (timer === null) {
      timer = setTimeout(() => {
        timer = null
        void read()
      }, wait)
    }
  }

  return {
    /** The list for the connection there is now, and whether this phone may switch it. */
    current() {
      const list = own()
      return {
        listed: list,
        switchable: list !== null && supported() && list.chatUsesAgy !== false
      }
    },
    /** A snapshot arrived: read the host's list when it names other saved logins. */
    noteSnapshot(wire: PodUsageWire) {
      const limits = wire.rateLimits
      const roster =
        limits.antigravityAccounts.kind === 'ok' ? limits.antigravityAccounts.value : []
      const host =
        limits.antigravityTarget.kind !== 'ok' || limits.antigravityTarget.value.runtime === 'host'
      if (!host || roster.length < 2) {
        return
      }
      const list = own()
      const ids = roster.map((entry) => entry.accountId)
      if (
        !list ||
        !sameLogins(
          list.accounts.map((account) => account.id),
          ids
        )
      ) {
        readSoon()
      }
    },
    /** A switch answered with the list as it now is. */
    replace(state: AntigravityAccountState) {
      replaced += 1
      listed = state
      listedOn = client.getGeneration?.()
      onChange()
    },
    /** Reads the list now (after a switch), however recently it was read. */
    async readNow() {
      await reading
      await read()
    },
    stop() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
  }
}

export type PodGeminiLogins = ReturnType<typeof createPodGeminiLogins>
