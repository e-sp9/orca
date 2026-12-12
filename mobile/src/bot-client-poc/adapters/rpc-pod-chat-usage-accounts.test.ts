import { describe, expect, it } from 'vitest'
import type { PodUsageAccount, PodUsageProvider } from '../core/pod-usage-model'
import { podLoginLabel } from './rpc-pod-chat-usage-accounts'
import { createPodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import { projectPodUsage } from './rpc-pod-chat-usage-projection'
import {
  MINUTE,
  POD_USAGE_SECRETS,
  hostUsageSnapshot,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'
import { PodUsageWireSchema } from './rpc-pod-chat-usage-wire'

const NOW = Date.UTC(2026, 11, 12, 3, 40)

type Stamp = { accountId: string | null; runtime: 'host'; wslDistro: null }

const host = (accountId: string | null): Stamp => ({ accountId, runtime: 'host', wslDistro: null })

/** A cached reading of another login, stamped with the login it names. */
function reading(
  provider: 'claude' | 'codex',
  stamp: Stamp,
  session: number,
  extra: Record<string, unknown> = {}
) {
  return {
    provider,
    session: { usedPercent: session, windowMinutes: 300, resetsAt: NOW + 60 * MINUTE },
    weekly: {
      usedPercent: 40,
      windowMinutes: 10_080,
      resetsAt: NOW + 3 * 24 * 60 * MINUTE,
      resetDescription: null
    },
    updatedAt: NOW - 2 * MINUTE,
    error: null,
    status: 'ok',
    usageMetadata: { readingAccount: stamp },
    ...extra
  }
}

function project(
  bend?: (snapshot: HostUsageSnapshot) => void,
  gemini: {
    listed: { accounts: { id: string; email: string | null }[] } | null
    switchable: boolean
  } = {
    listed: null,
    switchable: false
  }
) {
  const snapshot = hostUsageSnapshot(NOW)
  bend?.(snapshot)
  const keys = createPodUsageAccountKeys()
  return projectPodUsage(PodUsageWireSchema.parse(snapshot), { keyFor: keys.issuer(1), gemini })
    .providers
}

function rows(provider: PodUsageProvider | undefined) {
  return (provider?.accounts?.list ?? []).map((account: PodUsageAccount) => ({
    name: account.name,
    detail: account.detail,
    active: account.active,
    blocked: account.blocked,
    state: account.reading.state,
    issue: account.reading.issue,
    session: account.reading.groups[0]?.windows[0]?.usedPercent ?? null
  }))
}

describe('each login’s reading', () => {
  it('is found by the login its stamp names, whatever order the host cached them in', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude, { systemDefaultEmail: 'default@example.test' })
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'claude-system-default',
          rateLimits: reading('claude', host(null), 50),
          updatedAt: NOW,
          isFetching: false
        },
        {
          accountId: 'acct-claude-b',
          rateLimits: reading('claude', host('acct-claude-b'), 20),
          updatedAt: NOW,
          isFetching: false
        }
      ]
    })
    expect(rows(claude)).toEqual([
      {
        name: 'Person',
        detail: 'person@example.test ・ Example Organisation',
        active: true,
        blocked: null,
        state: 'ready',
        issue: null,
        session: 3
      },
      {
        name: 'person@example.test',
        detail: 'Example Organisation',
        active: false,
        blocked: null,
        state: 'ready',
        issue: null,
        session: 20
      },
      {
        name: 'システム既定',
        detail: 'default@example.test',
        active: false,
        blocked: null,
        state: 'ready',
        issue: null,
        session: 50
      }
    ])
    // The card itself still reads the login in use.
    expect(claude.groups[0].windows[0].usedPercent).toBe(3)
  })

  it('leaves a login unread when the cached reading names someone else, or there is none yet', () => {
    const [claude] = project((snapshot) => {
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'acct-claude-b',
          rateLimits: reading('claude', host('acct-claude-a'), 77),
          updatedAt: NOW,
          isFetching: false
        },
        { accountId: 'claude-system-default', rateLimits: null, updatedAt: NOW, isFetching: true }
      ]
    })
    expect(rows(claude).map(({ state, session }) => [state, session])).toEqual([
      ['ready', 3],
      ['unread', null],
      ['loading', null]
    ])
  })

  it('waits on a lapsed token (Claude’s stale-token, ChatGPT’s delegated refresh), still to be picked', () => {
    const [claude, chatgpt] = project((snapshot) => {
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'acct-claude-b',
          rateLimits: reading('claude', host('acct-claude-b'), 64, {
            status: 'error',
            usageMetadata: { readingAccount: host('acct-claude-b'), failureKind: 'stale-token' }
          }),
          updatedAt: NOW,
          isFetching: false
        }
      ]
      Object.assign(snapshot.codex, { systemDefault: { hasAuth: true, email: 'cli@example.test' } })
      snapshot.rateLimits.inactiveCodexAccounts = [
        {
          accountId: 'codex-system-default',
          rateLimits: {
            provider: 'codex',
            session: null,
            weekly: null,
            updatedAt: NOW - MINUTE,
            error: 'Codex needs the CLI to refresh',
            status: 'error',
            usageMetadata: {
              attemptedAccount: host(null),
              failureKind: 'delegated-refresh-required'
            }
          },
          updatedAt: NOW,
          isFetching: false
        }
      ]
    })
    expect(rows(claude)[1]).toMatchObject({
      blocked: null,
      state: 'ready',
      issue: 'waiting',
      session: 64
    })
    expect(rows(chatgpt)[1]).toMatchObject({
      name: 'システム既定',
      detail: 'cli@example.test',
      blocked: null,
      state: 'failed',
      issue: 'waiting'
    })
  })

  it('can’t be picked where the PC needs a sign-in first', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[1], { needsSignIn: true })
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'claude-system-default',
          rateLimits: reading('claude', host(null), 9, {
            status: 'error',
            session: null,
            weekly: null,
            usageMetadata: { attemptedAccount: host(null), failureKind: 'missing-credentials' }
          }),
          updatedAt: NOW,
          isFetching: false
        }
      ]
    })
    expect(rows(claude).map(({ blocked }) => blocked)).toEqual([
      null,
      'needs-sign-in',
      'needs-sign-in'
    ])
  })
})

describe('which logins are listed', () => {
  it('shows a saved account that runs on System default’s login once, not as a second reading', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[1], { runsOnSystemDefault: true })
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'acct-claude-b',
          rateLimits: reading('claude', host('acct-claude-b'), 33),
          updatedAt: NOW,
          isFetching: false
        }
      ]
    })
    expect(rows(claude)[1]).toMatchObject({ blocked: 'shared', state: 'unread', session: null })
    // In use, it is System default that says so.
    const [inUse] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[0], { runsOnSystemDefault: true })
    })
    expect(rows(inUse).find((row) => row.name === 'システム既定')?.blocked).toBe('shared')
    // One login of its own and System default's shared one: nothing to compare.
    const [single] = project((snapshot) => {
      Object.assign(snapshot.claude, {
        accounts: [{ ...snapshot.claude.accounts[0], runsOnSystemDefault: true }]
      })
    })
    expect(single.accounts).toBeNull()
  })

  it('keeps the plain card where there is one login: ChatGPT on System default alone, or without one', () => {
    const [, chatgpt] = project((snapshot) => {
      Object.assign(snapshot.codex, { systemDefault: { hasAuth: false } })
    })
    expect(chatgpt.accounts).toBeNull()
    const [, defaultOnly] = project((snapshot) => {
      Object.assign(snapshot.codex, {
        accounts: [],
        activeAccountId: null,
        activeAccountIdsByRuntime: { host: null, wsl: {} },
        systemDefault: { hasAuth: true }
      })
      Object.assign(snapshot.rateLimits.codex, { usageMetadata: { readingAccount: host(null) } })
    })
    expect(defaultOnly.accounts).toBeNull()
    expect(defaultOnly.state).toBe('ready')
  })

  it('keeps the plain card for a WSL target: nothing there is switched from the phone', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.rateLimits, { claudeTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' } })
    })
    expect(claude.accounts).toBeNull()
  })

  it('cleans names of control and direction marks, and tells twin emails apart only by readable names', () => {
    expect(podLoginLabel('  仕事‮用\n\tアカウント​ ')).toBe('仕事 用 アカウント')
    expect(podLoginLabel('\u0007‮')).toBeNull()
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[0], {
        organizationName: '1b4e28ba-2fa1-11d2-883f-0016d3cca427'
      })
      Object.assign(snapshot.claude.accounts[1], { organizationName: 'Example Organisation' })
    })
    expect(rows(claude).map(({ detail }) => detail)).toEqual([
      'person@example.test',
      'Example Organisation',
      null
    ])
  })
})

describe('Gemini’s saved Google logins', () => {
  const twoLogins = (snapshot: HostUsageSnapshot) => {
    Object.assign(snapshot.rateLimits, {
      antigravityAccounts: [
        {
          accountId: 'ag-account-55',
          email: 'person@example.test',
          active: true,
          selected: true,
          rateLimits: null
        },
        {
          accountId: 'ag-account-66',
          email: 'second@example.test',
          active: false,
          selected: false,
          rateLimits: {
            ...snapshot.rateLimits.antigravity,
            buckets: [],
            session: {
              usedPercent: 71,
              windowMinutes: 300,
              resetsAt: NOW + 60 * MINUTE,
              resetDescription: null
            },
            usageMetadata: { account: { id: 'ag-account-66', email: 'second@example.test' } }
          }
        }
      ]
    })
  }
  const listed = {
    accounts: [
      { id: 'ag-account-55', email: 'person@example.test' },
      { id: 'ag-account-66', email: 'second@example.test' }
    ]
  }

  it('lists them by id between the host’s list and the snapshot’s, each with its last reading', () => {
    const [, , gemini] = project(twoLogins, { listed, switchable: true })
    expect(gemini.accounts?.switchable).toBe(true)
    expect(rows(gemini).map(({ name, active, session }) => [name, active, session])).toEqual([
      ['person@example.test', true, 6],
      ['second@example.test', false, 71]
    ])
  })

  it('keeps the plain card until the host listed them, or while their owner can’t be told', () => {
    expect(project(twoLogins)[2].accounts).toBeNull()
    const [, , unverified] = project(
      (snapshot) => {
        twoLogins(snapshot)
        Object.assign(snapshot.rateLimits.antigravity.usageMetadata, { unverifiableOwner: true })
      },
      { listed, switchable: true }
    )
    expect(unverified.accounts).toBeNull()
  })
})

it('names no host id, organisation id, home folder, plan or host wording anywhere', () => {
  const providers = project((snapshot) => {
    snapshot.rateLimits.inactiveClaudeAccounts = [
      {
        accountId: 'acct-claude-b',
        rateLimits: reading('claude', host('acct-claude-b'), 20, {
          status: 'error',
          error: 'Codex usage endpoint returned 500',
          usageMetadata: { readingAccount: host('acct-claude-b'), failureKind: 'server' }
        }),
        updatedAt: NOW,
        isFetching: false
      }
    ]
  })
  const shown = JSON.stringify(providers)
  for (const secret of POD_USAGE_SECRETS) {
    expect(shown).not.toContain(secret)
  }
  expect(shown).not.toMatch(/orca|codex|antigravity|planType|resetDescription|home/i)
  expect(providers[0].accounts?.list.every((account) => /^login-\d+$/.test(account.key))).toBe(true)
})
