// A host's accounts snapshot as a desktop sends it, for the usage adapter's tests: the shape of a
// real one (rosters, readings with their stamps, Antigravity's four buckets, the Gemini CLI slot),
// carrying made-up ids, home folders, plan names and English host text that must never reach
// PodChat's screens, and made-up names and emails only the usage sheet's account list may show.
// It passes the official decoder as it is; a test bends it where it needs to.
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageProviderId,
  type PodUsageState
} from '../core/pod-usage-model'
import { createRpcPodChatUsage } from './rpc-pod-chat-usage'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Every string here that PodChat must never show or keep: ids, organisation ids, home folders,
 *  plans and the host's own English. */
export const POD_USAGE_SECRETS = [
  'org-uuid-7f3a',
  'org-uuid-default-2b',
  'acct-claude-a',
  'acct-claude-b',
  'acct-codex-a',
  'prov-acct-9',
  'ws-acct-7',
  'ag-account-55',
  'enterprise-plan-x',
  'Resets in 2 hr 29 min',
  'Gemini Weekly Quota',
  'Claude and GPT Models',
  'Gemini CLI is not signed in',
  '/Users/someone/.claude',
  '/Users/someone/.orca-claude-accounts',
  'Codex usage endpoint returned 500'
]

/** What the usage sheet's account list may show of a login, and nothing else may. */
export const POD_USAGE_SHEET_NAMES = [
  'person@example.test',
  'Example Organisation',
  'Example Workspace',
  'Person'
]

function window(usedPercent: number, windowMinutes: number, resetsAt: number | null) {
  return { usedPercent, windowMinutes, resetsAt, resetDescription: 'Resets in 2 hr 29 min' }
}

function bucket(
  id: string,
  group: string,
  usedPercent: number,
  windowMinutes: number,
  resetsAt: number | null
) {
  return {
    ...window(usedPercent, windowMinutes, resetsAt),
    id,
    group,
    name: 'Gemini Weekly Quota',
    windowName: windowMinutes === 300 ? '5 hours' : 'Weekly'
  }
}

/** An inactive-account list a test may fill with any entry. */
function noEntries(): unknown[] {
  return []
}

export function hostUsageSnapshot(now: number) {
  const updatedAt = now - MINUTE
  return {
    claude: {
      accounts: [
        {
          id: 'acct-claude-a',
          email: 'person@example.test',
          displayName: 'Person',
          managedAuthRuntime: 'host',
          organizationUuid: 'org-uuid-7f3a',
          organizationName: 'Example Organisation',
          home: '/Users/someone/.orca-claude-accounts/a'
        },
        {
          id: 'acct-claude-b',
          email: 'person@example.test',
          managedAuthRuntime: 'host',
          organizationName: 'Example Organisation',
          home: '/Users/someone/.orca-claude-accounts/b'
        }
      ],
      activeAccountId: 'acct-claude-a',
      systemDefaultOrganizationUuid: 'org-uuid-default-2b',
      systemDefaultHome: '/Users/someone/.claude'
    },
    codex: {
      accounts: [
        {
          id: 'acct-codex-a',
          email: 'person@example.test',
          providerAccountId: 'prov-acct-9',
          workspaceLabel: 'Example Workspace',
          workspaceAccountId: 'ws-acct-7',
          updatedAt: now - DAY
        }
      ],
      activeAccountId: 'acct-codex-a',
      activeAccountIdsByRuntime: { host: 'acct-codex-a', wsl: {} }
    },
    rateLimits: {
      claude: {
        provider: 'claude',
        session: window(3, 300, now + 149 * MINUTE),
        weekly: window(61, 10_080, now + 17 * HOUR),
        fableWeekly: window(35, 10_080, now + 17 * HOUR),
        planType: 'enterprise-plan-x',
        extraUsage: { enabled: false },
        updatedAt,
        error: null,
        status: 'ok',
        usageMetadata: {
          readingAccount: { accountId: 'acct-claude-a', runtime: 'host', wslDistro: null },
          credentialSource: '/Users/someone/.claude'
        }
      },
      codex: {
        provider: 'codex',
        session: null,
        weekly: window(60, 10_080, now + 4 * DAY),
        rateLimitResetCredits: {
          availableCount: 0,
          totalEarnedCount: 1,
          nextExpiresAt: null,
          credits: []
        },
        planType: 'enterprise-plan-x',
        updatedAt,
        error: null,
        status: 'ok',
        usageMetadata: {
          readingAccount: { accountId: 'acct-codex-a', runtime: 'host', wslDistro: null }
        }
      },
      antigravity: {
        provider: 'antigravity',
        session: window(6, 300, now + 3 * HOUR),
        weekly: window(51, 10_080, now + 2 * DAY),
        // Weekly first, as the host sends them.
        buckets: [
          bucket('gemini-weekly', 'Gemini Models', 51, 10_080, now + 2 * DAY),
          bucket('3p-weekly', 'Claude and GPT Models', 50, 10_080, now + 7 * DAY),
          bucket('gemini-5h', 'Gemini Models', 6, 300, now + 3 * HOUR),
          bucket('3p-5h', 'Claude and GPT Models', 0, 300, null)
        ],
        updatedAt,
        error: null,
        status: 'ok',
        usageMetadata: { account: { id: 'ag-account-55', email: 'person@example.test' } }
      },
      gemini: {
        provider: 'gemini',
        session: null,
        weekly: null,
        updatedAt: 0,
        error: 'Gemini CLI is not signed in',
        status: 'unavailable'
      },
      claudeTarget: { runtime: 'host', wslDistro: null },
      codexTarget: { runtime: 'host', wslDistro: null },
      antigravityTarget: { runtime: 'host', wslDistro: null },
      inactiveClaudeAccounts: noEntries(),
      inactiveCodexAccounts: noEntries(),
      antigravityAccounts: [
        {
          accountId: 'ag-account-55',
          email: 'person@example.test',
          active: true,
          selected: true,
          rateLimits: null
        }
      ]
    }
  }
}

export type HostUsageSnapshot = ReturnType<typeof hostUsageSnapshot>

type Pending = {
  method: string
  params: unknown
  reply: (result: unknown) => void
  refuse: (code: string, message: string) => void
  fail: (error: Error) => void
}

/** A client whose requests wait until the test answers them, and whose streams it drives. */
export function deferredRpcClient() {
  const pending: Pending[] = []
  const streams: { method: string; push: (payload: unknown) => void; closed: boolean }[] = []
  const link: { generation: number; state: 'connected' | 'disconnected' } = {
    generation: 1,
    state: 'connected'
  }
  let next = 0
  const port = {
    sendRequest: (method: string, params?: unknown) =>
      new Promise((resolve, reject) => {
        next += 1
        const id = String(next)
        pending.push({
          method,
          params,
          reply: (result) => resolve({ id, ok: true, result }),
          refuse: (code, message) => resolve({ id, ok: false, error: { code, message } }),
          fail: reject
        })
      }),
    subscribe: (method: string, _params: unknown, push: (payload: unknown) => void) => {
      const stream = { method, push, closed: false }
      streams.push(stream)
      return () => {
        stream.closed = true
      }
    },
    getState: () => link.state,
    getGeneration: () => link.generation,
    onStateChange: () => () => {}
  }
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
    client: port as unknown as RpcClient,
    pending,
    streams,
    link
  }
}

const PLAIN_LIST = JSON.stringify({ refreshUsage: false })

/** The usage adapter over a client the test drives: every state it delivered, and the sheet's
 *  ways to a login by the name it shows. */
export function usageHarness(capabilities: readonly string[] = []) {
  const rpc = deferredRpcClient()
  const usage = createRpcPodChatUsage(rpc.client, () => capabilities)
  const states: PodUsageState[] = []
  const stop = usage.subscribeUsage((state) => states.push(state))
  const last = () => states.at(-1) ?? POD_USAGE_EMPTY_STATE
  const provider = (id: PodUsageProviderId) =>
    last().usage?.providers.find((each) => each.id === id)
  const accounts = (id: PodUsageProviderId) => provider(id)?.accounts ?? null
  const row = (id: PodUsageProviderId, name: string) =>
    accounts(id)?.list.find((account) => account.name === name)
  const keyOf = (id: PodUsageProviderId, name: string) => row(id, name)?.key ?? 'missing'
  const revisionOf = (id: PodUsageProviderId) => accounts(id)?.revision ?? -1
  const inUse = (id: PodUsageProviderId = 'claude') =>
    accounts(id)?.list.find((account) => account.active)?.name
  const names = (id: PodUsageProviderId) => accounts(id)?.list.map((account) => account.name)
  /** Asks for the login the sheet names `name`, under the list's revision as it is now. */
  const switchTo = (id: PodUsageProviderId, name: string) =>
    usage.switchUsageAccount(id, keyOf(id, name), revisionOf(id))
  const push = (payload: unknown) => rpc.streams.at(-1)?.push(payload)
  const sent = () => rpc.pending.map(({ method, params }) => [method, params])
  const sentOf = (method: string) => sent().filter(([each]) => each === method)
  /** Answers with `payload` the plain usage list a switch to Claude's or ChatGPT's System default
   *  reads right before it is sent: the request asked last. */
  const answerReadFirst = (payload: unknown) => {
    const read = rpc.pending.at(-1)
    if (read?.method !== 'accounts.list' || JSON.stringify(read.params) !== PLAIN_LIST) {
      throw new Error('no plain usage list asked last')
    }
    read.reply(payload)
  }
  return {
    ...rpc,
    usage,
    states,
    stop,
    last,
    provider,
    accounts,
    row,
    keyOf,
    revisionOf,
    inUse,
    names,
    switchTo,
    push,
    sent,
    sentOf,
    answerReadFirst
  }
}
