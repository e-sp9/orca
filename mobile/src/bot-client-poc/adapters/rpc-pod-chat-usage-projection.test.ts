import { describe, expect, it } from 'vitest'
import { decodeAccountsSnapshot } from '../../accounts/accounts-snapshot'
import type { PodUsageProvider } from '../core/pod-usage-model'
import { projectPodUsage } from './rpc-pod-chat-usage-projection'
import { podUsageIssueOf } from './rpc-pod-chat-usage-rows'
import {
  DAY,
  HOUR,
  MINUTE,
  POD_USAGE_SECRETS,
  POD_USAGE_SHEET_NAMES,
  hostUsageSnapshot,
  type HostUsageSnapshot
} from './rpc-pod-chat-usage.test-fixture'
import { PodUsageWireSchema } from './rpc-pod-chat-usage-wire'

const NOW = Date.UTC(2026, 11, 12, 3, 40)

function project(bend?: (snapshot: HostUsageSnapshot) => void) {
  const snapshot = hostUsageSnapshot(NOW)
  bend?.(snapshot)
  return projectPodUsage(PodUsageWireSchema.parse(snapshot)).providers
}

function rows(provider: PodUsageProvider) {
  return provider.groups.map((group) => [
    group.id,
    group.windows.map((window) => [window.kind, window.usedPercent, window.resetsAt])
  ])
}

describe('a real-shaped snapshot', () => {
  it('passes the official decoder as it is', () => {
    expect(() => decodeAccountsSnapshot(hostUsageSnapshot(NOW))).not.toThrow()
  })

  it('becomes Claude, ChatGPT and Gemini rows in their fixed order', () => {
    const [claude, chatgpt, gemini] = project()
    expect(claude).toMatchObject({
      id: 'claude',
      state: 'ready',
      issue: null,
      updatedAt: NOW - MINUTE
    })
    expect(rows(claude)).toEqual([
      [
        'main',
        [
          ['five-hour', 3, NOW + 149 * MINUTE],
          ['weekly', 61, NOW + 17 * HOUR],
          ['fable-weekly', 35, NOW + 17 * HOUR]
        ]
      ]
    ])
    // No 5-hour window reported: no row; no credit to use: no note.
    expect(chatgpt).toMatchObject({ id: 'chatgpt', state: 'ready', resetCredits: null })
    expect(rows(chatgpt)).toEqual([['main', [['weekly', 60, NOW + 4 * DAY]]]])
    // Each group's 5時間 before its 週次, though the host sent the weekly ones first.
    expect(gemini.state).toBe('ready')
    expect(rows(gemini)).toEqual([
      [
        'gemini-models',
        [
          ['five-hour', 6, NOW + 3 * HOUR],
          ['weekly', 51, NOW + 2 * DAY]
        ]
      ],
      [
        'third-party',
        [
          ['five-hour', 0, null],
          ['weekly', 50, NOW + 7 * DAY]
        ]
      ]
    ])
  })

  it('keeps no id, home folder, plan, host wording or host-side provider name', () => {
    const providers = project((snapshot) => {
      snapshot.rateLimits.codex.status = 'error'
      Object.assign(snapshot.rateLimits.codex, {
        error: 'Codex usage endpoint returned 500',
        usageMetadata: { failureKind: 'server' }
      })
    })
    const shown = JSON.stringify(providers)
    for (const secret of POD_USAGE_SECRETS) {
      expect(shown).not.toContain(secret)
    }
    expect(shown).not.toMatch(/orca|codex|antigravity|resetDescription|planType|email|home/i)
    // Names and emails live in the account lists only, never beside the card's own reading.
    const outside = JSON.stringify(providers.map(({ accounts: _accounts, ...rest }) => rest))
    for (const name of POD_USAGE_SHEET_NAMES) {
      expect(outside).not.toContain(name)
    }
  })
})

describe('one provider PodChat cannot read', () => {
  it('fails Claude alone when its share is out of range', () => {
    const [claude, chatgpt, gemini] = project((snapshot) => {
      snapshot.rateLimits.claude.session.usedPercent = 104
    })
    expect(claude).toMatchObject({ state: 'failed', issue: 'unknown', groups: [] })
    expect(chatgpt.state).toBe('ready')
    expect(gemini.state).toBe('ready')
  })

  it('fails ChatGPT alone on a state a newer host names', () => {
    const [claude, chatgpt, gemini] = project((snapshot) => {
      snapshot.rateLimits.codex.status = 'paused'
    })
    expect(chatgpt.state).toBe('failed')
    expect([claude.state, gemini.state]).toEqual(['ready', 'ready'])
  })

  it('fails Gemini alone on a bucket out of range', () => {
    const [claude, chatgpt, gemini] = project((snapshot) => {
      snapshot.rateLimits.antigravity.buckets[0].usedPercent = 102
    })
    expect(gemini.state).toBe('failed')
    expect([claude.state, chatgpt.state]).toEqual(['ready', 'ready'])
  })

  it('fails closed when the roster that tells whose reading it is cannot be read', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude, { activeAccountId: 42 })
    })
    expect(claude.state).toBe('failed')
  })
})

describe('ChatGPT', () => {
  it('shows its 5時間 before its 週次, and reset credits only when there is one to use', () => {
    const [, chatgpt] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.codex, {
        session: {
          usedPercent: 23,
          windowMinutes: 300,
          resetsAt: NOW + HOUR,
          resetDescription: 'x'
        },
        rateLimitResetCredits: { availableCount: 2, nextExpiresAt: NOW + 8 * DAY, credits: [] }
      })
    })
    expect(rows(chatgpt)).toEqual([
      [
        'main',
        [
          ['five-hour', 23, NOW + HOUR],
          ['weekly', 60, NOW + 4 * DAY]
        ]
      ]
    ])
    expect(chatgpt.resetCredits).toEqual({ available: 2, nextExpiresAt: NOW + 8 * DAY })
  })
})

it('selects the Claude WSL distro and waits for its own reading', () => {
  const source = hostUsageSnapshot(NOW)
  const active = source.rateLimits.claude
  const wslAccount = {
    id: 'acct-claude-wsl',
    email: 'wsl@example.test',
    managedAuthRuntime: 'wsl',
    wslDistro: 'Ubuntu'
  }
  const base = {
    ...source,
    claude: {
      ...source.claude,
      accounts: [...source.claude.accounts, wslAccount],
      activeAccountIdsByRuntime: {
        host: source.claude.activeAccountId,
        wsl: { ubuntu: wslAccount.id }
      }
    },
    rateLimits: {
      ...source.rateLimits,
      claudeTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' }
    }
  }
  for (const claude of [active, null]) {
    const withoutUbuntu = { ...base, rateLimits: { ...base.rateLimits, claude } }
    const [waiting] = projectPodUsage(
      PodUsageWireSchema.parse(decodeAccountsSnapshot(withoutUbuntu))
    ).providers
    expect(waiting).toMatchObject({ state: 'loading', groups: [] })
  }

  const ubuntu = {
    accountId: wslAccount.id,
    updatedAt: active.updatedAt,
    isFetching: false,
    rateLimits: {
      ...active,
      weekly: { ...active.weekly, usedPercent: 85 },
      usageMetadata: {
        readingAccount: { accountId: wslAccount.id, runtime: 'wsl', wslDistro: 'Ubuntu' },
        authProvenance: 'profile:acct-claude-wsl:wsl:Ubuntu'
      }
    }
  }
  const [claude] = projectPodUsage(
    PodUsageWireSchema.parse(
      decodeAccountsSnapshot({
        ...base,
        rateLimits: { ...base.rateLimits, inactiveClaudeAccounts: [ubuntu] }
      })
    )
  ).providers
  expect(claude.state).toBe('ready')
  expect(claude.groups[0]?.windows.find((window) => window.kind === 'weekly')?.usedPercent).toBe(85)
})

describe('Gemini', () => {
  it('sorts buckets without ids by their group and length, and names an unknown one by length only', () => {
    const [, , gemini] = project((snapshot) => {
      const extra = { ...snapshot.rateLimits.antigravity.buckets[0] }
      Object.assign(snapshot.rateLimits.antigravity, {
        buckets: snapshot.rateLimits.antigravity.buckets.map((each) => ({ ...each, id: undefined }))
      })
      snapshot.rateLimits.antigravity.buckets.push(
        { ...extra, id: 'image-daily', windowMinutes: 1440, usedPercent: 12 },
        // A twin of a row keeps the one used more.
        { ...extra, id: 'gemini-weekly', usedPercent: 77 }
      )
    })
    expect(gemini.groups.map((group) => group.id)).toEqual([
      'gemini-models',
      'third-party',
      'other'
    ])
    expect(gemini.groups[0].windows.map((window) => [window.kind, window.usedPercent])).toEqual([
      ['five-hour', 6],
      ['weekly', 77]
    ])
    expect(gemini.groups[2].windows).toEqual([
      {
        id: 'other:other-1440',
        kind: 'other',
        usedPercent: 12,
        resetsAt: NOW + 2 * DAY,
        windowMinutes: 1440
      }
    ])
  })

  it('uses Antigravity’s two windows without a breakdown, then the Gemini CLI’s, never both', () => {
    const [, , plain] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.antigravity, { buckets: undefined })
    })
    expect(rows(plain)).toEqual([
      [
        'main',
        [
          ['five-hour', 6, NOW + 3 * HOUR],
          ['weekly', 51, NOW + 2 * DAY]
        ]
      ]
    ])
    const [, , cli] = project((snapshot) => {
      Object.assign(snapshot.rateLimits, { antigravity: null })
      Object.assign(snapshot.rateLimits.gemini, {
        status: 'ok',
        updatedAt: NOW - MINUTE,
        weekly: {
          usedPercent: 40,
          windowMinutes: 10_080,
          resetsAt: NOW + DAY,
          resetDescription: 'x'
        }
      })
    })
    expect(rows(cli)).toEqual([['main', [['weekly', 40, NOW + DAY]]]])
  })

  it('is 未設定 when neither reports anything', () => {
    const [, , gemini] = project((snapshot) => {
      Object.assign(snapshot.rateLimits, { antigravity: null })
    })
    expect(gemini).toMatchObject({ state: 'not-set-up', groups: [] })
  })
})

describe('the host’s state without a window', () => {
  it.each([
    ['fetching', 'loading'],
    ['idle', 'unread'],
    ['unavailable', 'not-set-up'],
    ['error', 'failed']
  ])('%s reads as %s', (status, state) => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.claude, {
        status,
        session: null,
        weekly: null,
        fableWeekly: null,
        usageMetadata: {
          ...snapshot.rateLimits.claude.usageMetadata,
          ...(status === 'error' ? { failureKind: 'stale-token' } : {})
        }
      })
    })
    expect(claude.state).toBe(state)
    // A lapsed token on an idle login waits for its CLI's next run; no sign-in is asked for.
    expect(claude.issue).toBe(status === 'error' ? 'waiting' : null)
  })

  it('keeps the last windows under a failed refresh, with the reason', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.claude, {
        status: 'error',
        error: 'Rate limited by upstream',
        usageMetadata: { ...snapshot.rateLimits.claude.usageMetadata, failureKind: 'rate-limited' }
      })
    })
    expect(claude).toMatchObject({ state: 'ready', issue: 'busy' })
    expect(claude.groups[0].windows).toHaveLength(3)
  })

  it.each([
    ['missing-credentials', 'claude', 'sign-in'],
    ['keychain-unavailable', 'codex', 'sign-in'],
    ['missing-scope', 'claude', 'sign-in'],
    ['no-subscription', 'claude', 'no-plan'],
    ['deferred-by-live-session', 'claude', 'busy'],
    ['network', 'codex', 'network'],
    ['server', 'antigravity', 'network'],
    ['parse', 'claude', 'unknown'],
    ['a-kind-from-a-newer-host', 'codex', 'unknown'],
    [undefined, 'claude', 'unknown']
  ])('failure %s of %s is %s', (kind, provider, issue) => {
    expect(podUsageIssueOf(kind, provider)).toBe(issue)
  })

  it.each([
    // Only an idle login's lapsed token waits for its CLI's next run, as the host words it.
    ['stale-token', 'claude', 'waiting'],
    ['delegated-refresh-required', 'codex', 'waiting'],
    // Codex's stale token is a login only signing in again fixes.
    ['stale-token', 'codex', 'sign-in'],
    ['delegated-refresh-required', 'claude', 'unknown'],
    ['stale-token', 'antigravity', 'unknown']
  ])('a lapsed token (%s) of %s is %s', (kind, provider, issue) => {
    expect(podUsageIssueOf(kind, provider)).toBe(issue)
  })

  it('asks ChatGPT’s card for a sign-in on its stale token, and lets Claude’s wait', () => {
    const [claude, chatgpt] = project((snapshot) => {
      for (const reading of [snapshot.rateLimits.claude, snapshot.rateLimits.codex]) {
        Object.assign(reading, {
          status: 'error',
          error: 'token expired',
          usageMetadata: { ...reading.usageMetadata, failureKind: 'stale-token' }
        })
      }
    })
    expect(claude.issue).toBe('waiting')
    expect(chatgpt.issue).toBe('sign-in')
  })
})

describe('whose reading it is', () => {
  it('waits for the newly selected Claude login instead of showing the previous one’s', () => {
    const [claude] = project((snapshot) => {
      snapshot.claude.activeAccountId = 'acct-claude-b'
    })
    expect(claude).toMatchObject({ state: 'loading', groups: [] })
  })

  it('finds the selected login’s own reading among the inactive ones', () => {
    const [claude] = project((snapshot) => {
      snapshot.claude.activeAccountId = 'acct-claude-b'
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'acct-claude-b',
          updatedAt: NOW - 2 * MINUTE,
          isFetching: false,
          rateLimits: {
            ...snapshot.rateLimits.claude,
            session: {
              usedPercent: 44,
              windowMinutes: 300,
              resetsAt: NOW + HOUR,
              resetDescription: 'x'
            },
            updatedAt: NOW - 2 * MINUTE,
            usageMetadata: {
              readingAccount: { accountId: 'acct-claude-b', runtime: 'host', wslDistro: null }
            }
          }
        }
      ]
    })
    expect(claude.state).toBe('ready')
    expect(claude.groups[0].windows[0].usedPercent).toBe(44)
  })

  it('never shows a host login’s Codex reading for a WSL target', () => {
    const [, chatgpt] = project((snapshot) => {
      Object.assign(snapshot.rateLimits, { codexTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' } })
      Object.assign(snapshot.codex, {
        activeAccountIdsByRuntime: { host: 'acct-codex-a', wsl: { Ubuntu: null } }
      })
    })
    expect(chatgpt).toMatchObject({ state: 'loading', groups: [] })
  })

  it('shows an older host’s unstamped reading when it has no saved login', () => {
    const [claude] = project((snapshot) => {
      snapshot.claude.accounts = []
      Object.assign(snapshot.claude, { activeAccountId: null })
      Object.assign(snapshot.rateLimits.claude, { usageMetadata: undefined })
    })
    expect(claude.state).toBe('ready')
  })

  it('leaves out an Antigravity reading of another login than the active one', () => {
    const [, , other] = project((snapshot) => {
      snapshot.rateLimits.antigravity.usageMetadata.account.id = 'ag-account-previous'
    })
    expect(other).toMatchObject({ state: 'loading', groups: [] })
    const [, , unvouched] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.antigravity.usageMetadata, { unverifiableOwner: true })
    })
    expect(unvouched.state).toBe('loading')
  })
})
