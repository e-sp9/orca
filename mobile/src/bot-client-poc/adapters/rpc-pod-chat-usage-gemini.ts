// The host's saved Google logins for Gemini's account list, read through the official typed
// `accounts.antigravityList` (the host's own, `{ runtime: 'host' }`) only on a host that takes a
// phone's switch of them, and only once a snapshot or a list shows two or more: a host with one or
// none never gets the request. Read again when a snapshot or a list names other logins, another one
// in use or selected, or another email for one, than the last read did; when the sheet opens while
// two or more are named (also when the first read failed or the host's capabilities came later);
// at most every half minute either way; and right before a switch, which goes ahead only if that
// read succeeds. What is compared is the roster in force, never an answer the rosters didn't take.
// Each read is numbered on the adapter's clock as it is asked: what it says (who is in use and
// selected) is shown over Gemini's roster unless something newer said otherwise, and a switch's own
// answer replaces the list unless a read asked after it did. Every answer is checked against the
// connection and the stream it was asked on before it changes anything; none of it ever says
// where new chats run, which logins the host keeps, or lifts a hold (that is the rosters' alone).
// This phone may switch them only where the host says new chats run on agy (`chatUsesAgy: true`):
// a host that can't tell, or runs them elsewhere, keeps the comparison without a switch.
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
import { podGeminiEmailsAgree } from './rpc-pod-chat-usage-gemini-card'
import type { PodUsageGeminiParts } from './rpc-pod-chat-usage-compose'
import { podUsageFailureReason, type PodUsageRefreshFailure } from './rpc-pod-chat-usage-read'

export const POD_GEMINI_LIST_GAP_MS = 30_000
const LIST_TIMEOUT_MS = 20_000

type Timer = ReturnType<typeof setTimeout>

/** A read of the host's list: done, or why not. */
export type PodGeminiRead = 'ok' | PodUsageRefreshFailure

/** What a list must agree with a snapshot on: its logins, the one in use and the one selected. */
function agreement(ids: readonly string[], active: string | null, selected: string | null) {
  return JSON.stringify([[...ids].sort(), active, selected])
}

export function createPodGeminiLogins(
  client: RpcClient,
  capabilities: () => readonly string[],
  deps: {
    /** A number on the adapter's clock for a read being asked. */
    ask: () => number
    /** The stream there is now: an answer asked on another changes nothing. */
    stream: () => number
    /** A read answered, asked at `asked` on the stream `stream`. */
    onList: (state: AntigravityAccountState, asked: number, stream: number) => void
  }
) {
  let listed: AntigravityAccountState | null = null
  /** The connection the list was read on, and when it was asked (or the switch sent). */
  let listedOn: unknown = Symbol('none')
  let listedAt = 0
  let reading: Promise<PodGeminiRead> | null = null
  let lastAt = -Infinity
  let timer: Timer | null = null
  /** The latest snapshot or list names two or more of the host's own saved Google logins. */
  let wanted = false

  const supported = () => {
    const known = capabilities()
    return (
      known.includes(ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY) &&
      known.includes(PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY)
    )
  }

  const own = () => (listed && listedOn === client.getGeneration?.() ? listed : null)

  const read = (): Promise<PodGeminiRead> => {
    if (reading) {
      return reading
    }
    if (!supported()) {
      return Promise.resolve('unsupported')
    }
    if (client.getState() !== 'connected') {
      return Promise.resolve('offline')
    }
    lastAt = Date.now()
    const generation = client.getGeneration?.()
    const stream = deps.stream()
    const asked = deps.ask()
    const sameConnection = () => generation === client.getGeneration?.() && stream === deps.stream()
    reading = listAntigravityAccounts
      .request(client, ANTIGRAVITY_HOST_TARGET, {
        timeoutMs: LIST_TIMEOUT_MS,
        failWhenDisconnected: true
      })
      .then((reply): PodGeminiRead => {
        if (!sameConnection()) {
          return 'connection-changed'
        }
        const state = listAntigravityAccounts.interpret(reply)
        if (listedOn !== generation || asked > listedAt) {
          listed = state
          listedOn = generation
          listedAt = asked
        }
        deps.onList(state, asked, stream)
        return 'ok'
      })
      .catch((error: unknown): PodGeminiRead =>
        sameConnection()
          ? podUsageFailureReason(error, client.getState() === 'connected')
          : 'connection-changed'
      )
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
    /** The list for the connection there is now, and whether this phone may switch it now. */
    current() {
      const list = own()
      return {
        listed: list,
        switchable: list !== null && supported() && list.chatUsesAgy === true
      }
    },
    /** What a question before a switch relies on in the host's list: its logins, who is in use
     *  and selected, whether new launches put the selected one back, where new chats run. */
    mark(): string {
      const list = own()
      return JSON.stringify(
        list && [
          list.accounts.map((account) => [account.id, account.email]),
          list.activeAccountId,
          list.selectedAccountId,
          list.restoresSelectionAtLaunch === true,
          list.chatUsesAgy === true
        ]
      )
    },
    /** Gemini's roster in force after a snapshot or a list: read the host's list when it names
     *  other saved logins, another one in use or selected, or another email for one. */
    noteRoster(parts: PodUsageGeminiParts | null) {
      const roster = parts?.accounts.kind === 'ok' ? parts.accounts.value : []
      const host =
        parts !== null && (parts.target.kind !== 'ok' || parts.target.value.runtime === 'host')
      wanted = host && roster.length >= 2
      if (!wanted) {
        return
      }
      const actives = roster.filter((entry) => entry.active)
      // An older host leaves out who is selected: only who is in use is compared then.
      const saysSelected = roster.some((entry) => entry.selected !== undefined)
      const list = own()
      const streamed = agreement(
        roster.map((entry) => entry.accountId),
        actives.length === 1 ? actives[0].accountId : null,
        saysSelected ? (roster.find((entry) => entry.selected)?.accountId ?? null) : null
      )
      if (
        !list ||
        agreement(
          list.accounts.map((account) => account.id),
          list.activeAccountId,
          saysSelected ? list.selectedAccountId : null
        ) !== streamed ||
        !list.accounts.every((account) => podGeminiEmailsAgree(account, roster))
      ) {
        readSoon()
      }
    },
    /** The sheet opened: what the host says now (its logins, and where new chats run), also when
     *  no read has succeeded yet. */
    readSoon() {
      if (own() || wanted) {
        readSoon()
      }
    },
    /** A switch answered, on the connection `generation` names, sent at `at`: the list as it now
     *  is, unless a read asked after the switch already said. */
    replace(state: AntigravityAccountState, generation: unknown, at: number) {
      if (generation === client.getGeneration?.() && (listedOn !== generation || at > listedAt)) {
        listed = state
        listedOn = generation
        listedAt = at
      }
    },
    /** Reads the list now (before and after a switch), however recently it was read: whether this
     *  read succeeded. */
    async readNow(): Promise<PodGeminiRead> {
      await reading
      return read()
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
