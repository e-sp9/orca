import { describe, expect, it } from 'vitest'
import type { PodUsageAccount, PodUsageProvider } from '../core/pod-usage-model'
import { podLoginLabel, podShownEmail, podShownName } from './rpc-pod-chat-usage-labels'
import { createPodUsageAccountKeys } from './rpc-pod-chat-usage-keys'
import { projectPodUsage } from './rpc-pod-chat-usage-projection'
import { createPodClaudeSystemSignIn } from './rpc-pod-chat-usage-signin'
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
    listed: {
      accounts: { id: string; email: string | null }[]
      restoresSelectionAtLaunch?: true
    } | null
    switchable: boolean
  } = {
    listed: null,
    switchable: false
  }
) {
  const snapshot = hostUsageSnapshot(NOW)
  bend?.(snapshot)
  const keys = createPodUsageAccountKeys()
  const wire = PodUsageWireSchema.parse(snapshot)
  return projectPodUsage(wire, {
    keyFor: keys.issuer(1),
    markFor: keys.markFor,
    claudeSystemSignedOut: createPodClaudeSystemSignIn().observe(wire, 1),
    gemini
  }).providers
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
  expect(
    providers[0].accounts?.list.every((account) => /^login-\d+-\d+-\d+$/.test(account.key))
  ).toBe(true)
  expect(providers.every((provider) => /^mark-\d+-\d+$/.test(provider.activeMark ?? ''))).toBe(true)
})

describe('a saved Claude account in use on System default’s login', () => {
  it('reads the host’s System default stamp on its card, once, System default saying so', () => {
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[0], { runsOnSystemDefault: true })
      Object.assign(snapshot.claude, { systemDefaultEmail: 'cli@example.test' })
      Object.assign(snapshot.rateLimits.claude, {
        session: { usedPercent: 99, windowMinutes: 300, resetsAt: NOW + 60 * MINUTE },
        usageMetadata: { readingAccount: host(null) }
      })
    })
    expect(claude).toMatchObject({ state: 'ready' })
    expect(claude.groups[0].windows[0].usedPercent).toBe(99)
    expect(rows(claude)).toEqual([
      expect.objectContaining({ name: 'Person', active: true, session: 99 }),
      expect.objectContaining({ name: 'person@example.test', blocked: null }),
      expect.objectContaining({ name: 'システム既定', blocked: 'shared', session: null })
    ])
  })
})

describe('System default with nothing to switch to', () => {
  it('can’t be picked for Claude where no credentials were found and no login is named', () => {
    const [claude] = project((snapshot) => {
      snapshot.rateLimits.inactiveClaudeAccounts = [
        {
          accountId: 'claude-system-default',
          rateLimits: reading('claude', host(null), 0, {
            status: 'unavailable',
            session: null,
            weekly: null,
            usageMetadata: { attemptedAccount: host(null), failureKind: 'missing-credentials' }
          }),
          updatedAt: NOW,
          isFetching: false
        }
      ]
    })
    expect(rows(claude).at(-1)).toMatchObject({ name: 'システム既定', blocked: 'needs-sign-in' })
  })

  it('is left out for ChatGPT where the host holds no ChatGPT login there', () => {
    for (const systemDefault of [
      { hasAuth: true, authKind: 'none', email: 'cli@example.test' },
      { hasAuth: false, authKind: 'none' },
      {}
    ]) {
      const [, chatgpt] = project((snapshot) => {
        Object.assign(snapshot.codex, { systemDefault })
      })
      expect(chatgpt.accounts).toBeNull()
    }
    const [, signedIn] = project((snapshot) => {
      Object.assign(snapshot.codex, {
        systemDefault: { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
      })
    })
    expect(rows(signedIn).map(({ name }) => name)).toEqual(['person@example.test', 'システム既定'])
  })

  it('needs a sign-in for ChatGPT’s stale token, while its delegated refresh only waits', () => {
    const codexFailure = (failureKind: string) => (snapshot: HostUsageSnapshot) => {
      Object.assign(snapshot.codex, {
        systemDefault: { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
      })
      snapshot.rateLimits.inactiveCodexAccounts = [
        {
          accountId: 'codex-system-default',
          rateLimits: reading('codex', host(null), 0, {
            status: 'error',
            session: null,
            weekly: null,
            error: 'token expired',
            usageMetadata: { attemptedAccount: host(null), failureKind }
          }),
          updatedAt: NOW,
          isFetching: false
        }
      ]
    }
    const [, stale] = project(codexFailure('stale-token'))
    expect(rows(stale)[1]).toMatchObject({ issue: 'sign-in', blocked: 'needs-sign-in' })
    const [, delegated] = project(codexFailure('delegated-refresh-required'))
    expect(rows(delegated)[1]).toMatchObject({ issue: 'waiting', blocked: null })
  })
})

describe('a target the host left unclear', () => {
  it('shows no host login’s ChatGPT reading for a WSL target an older host names no selection for', () => {
    const [, chatgpt] = project((snapshot) => {
      Object.assign(snapshot.codex, { activeAccountIdsByRuntime: undefined })
      Object.assign(snapshot.rateLimits, { codexTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' } })
    })
    expect(chatgpt).toMatchObject({ groups: [] })
    expect(chatgpt.accounts).toBeNull()
  })

  it('fails closed on a target sent as null, keeping an omitted one as the host’s', () => {
    const [nullClaude] = project((snapshot) => {
      Object.assign(snapshot.rateLimits, { claudeTarget: null })
    })
    expect(nullClaude).toMatchObject({ state: 'failed', groups: [] })
    expect(nullClaude.accounts ?? null).toBeNull()
    const [omitted] = project((snapshot) => {
      Reflect.deleteProperty(snapshot.rateLimits, 'claudeTarget')
    })
    expect(omitted.state).toBe('ready')
    expect(omitted.accounts?.list).toHaveLength(3)
  })
})

describe('names the sheet shows', () => {
  it('never shows an internal name, a folder, an id or a host id as a name, falling back to the email', () => {
    for (const displayName of [
      'codex /home/demo',
      'Work Orca',
      '~/accounts/work',
      'C:\\Users\\demo',
      '/Users/demo/.config',
      '1b4e28ba-2fa1-11d2-883f-0016d3cca427',
      'acct-claude-a',
      'ACCT-CLAUDE-B'
    ]) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0]).toMatchObject({ name: 'person@example.test' })
    }
    const [claude] = project((snapshot) => {
      Object.assign(snapshot.claude.accounts[0], { organizationName: 'Antigravity team' })
      Object.assign(snapshot.claude.accounts[1], { organizationName: '/home/demo/org' })
    })
    expect(rows(claude).map(({ detail }) => detail)).toEqual(['person@example.test', null, null])
  })

  it('never shows a folder after a mark or at the root, nor any id the roster carries (Sol M5, Astra M7)', () => {
    for (const displayName of [
      '/example-private',
      '作業先=/Users/example/.claude',
      '個人用：/Users/demo/key',
      '保存先 (/srv/claude)',
      '共有「~someone/work」',
      'ドライブ:D:\\claude',
      '//server/share',
      'org-uuid-7f3a',
      'ORG-UUID-DEFAULT-2B',
      'org-uuid-7f3a の仕事'
    ]) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: 'person@example.test' })
    }
    // A name with a slash that is no folder stays.
    for (const displayName of ['A / B', '仕事: 個人用']) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: displayName })
    }
    // ChatGPT's provider and workspace ids, as names.
    for (const displayName of ['prov-acct-9', 'WS-ACCT-7']) {
      const [, chatgpt] = project((snapshot) => {
        Object.assign(snapshot.codex.accounts[0], { displayName })
        Object.assign(snapshot.codex, {
          systemDefault: { hasAuth: true, authKind: 'oauth', email: 'cli@example.test' }
        })
      })
      expect(rows(chatgpt)[0], displayName).toMatchObject({ name: 'person@example.test' })
    }
  })

  it('never shows a folder after any mark, nor an email naming one (Astra M5)', () => {
    for (const displayName of [
      '仕事・/Users/demo/key',
      '保存先→/Users/example/data',
      '組織#C:\\Users\\example\\demo',
      '設定/.config',
      'メモ#~/notes',
      '共有#\\\\server\\share',
      '保存先→C:/Users',
      'a/b/c'
    ]) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: 'person@example.test' })
    }
    for (const email of [
      'local@/Users/me/.config',
      'local@example.test/x',
      'local@example.test\\x',
      'local @example.test',
      'local@\u0007example.test'
    ]) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName: undefined, email })
      })
      expect(rows(claude)[0], email).toMatchObject({ name: '保存済みのアカウント' })
      expect(JSON.stringify(rows(claude)), email).not.toContain('/Users/me')
    }
    // A name with spaces around its slash, a slash between two words, and an ordinary email stay.
    for (const displayName of ['A / B', 'R&D/営業']) {
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: displayName })
      expect(rows(claude)[0].detail, displayName).toContain('person@example.test')
    }
  })
})

describe('names and emails in any script (Round 4)', () => {
  it('never shows a name holding a folder of two or more levels in any script, after any mark (Sol M4, Astra M3)', () => {
    for (const displayName of [
      '仕事・/利用者/例/鍵',
      '仕事・/Users/山田/資料',
      '領収書→/home/太郎/docs',
      'メモ:/山田/資料',
      '控え（/ユーザー/花子/書類）',
      '保存先⇒/データ/年度',
      '仕事・/鍵',
      '設定/.設定',
      '~山田/書類',
      '経理#C:\\ユーザー\\山田',
      '経理→D:/山田/書類',
      '共有#\\\\サーバー\\共有'
    ]) {
      expect(podShownName(displayName, new Set()), displayName).toBeNull()
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: 'person@example.test' })
      // As the second line telling two logins of one email apart, too.
      const [twins] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName: undefined })
        Object.assign(snapshot.claude.accounts[1], { organizationName: displayName })
      })
      expect(JSON.stringify(rows(twins)), displayName).not.toContain(displayName)
    }
  })

  it('never shows a name holding a folder of two or more levels with spaces inside its folders, after any mark (Astra R5 m2)', () => {
    for (const displayName of [
      '仕事▶/共有 資料/山田 太郎/鍵',
      '原本｜/共有 会計/領収書',
      '控え★/共有 資料/年度',
      'メモ/共有 資料/山田',
      'Team ▸/Shared Docs/key'
    ]) {
      expect(podShownName(displayName, new Set()), displayName).toBeNull()
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: 'person@example.test' })
      const [twins] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName: undefined })
        Object.assign(snapshot.claude.accounts[1], { organizationName: displayName })
      })
      expect(JSON.stringify(rows(twins)), displayName).not.toContain(displayName)
    }
    // Spaces around a slash, or one slash between two words, still make a name.
    for (const displayName of ['A / B', 'R&D/営業', '開発/営業', '共有 資料 / 山田 太郎']) {
      expect(podShownName(displayName, new Set()), displayName).toBe(displayName)
    }
  })

  it('keeps a date standing as a word, and leaves out a name of two slashes with no space either side, as a folder (Fable R5b m2)', () => {
    for (const displayName of [
      '2026/12/13 作成',
      '作成 2026/1/5',
      '2026/12/13',
      'R&D/営業 2026/12/13'
    ]) {
      expect(podShownName(displayName, new Set()), displayName).toBe(displayName)
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: displayName })
    }
    // A date inside a folder, or run into a word, and two slashes with no space either side, are
    // left out as folders: the next name in line is shown.
    for (const displayName of [
      '営業/開発/企画',
      '2026/12/13作成',
      '/backup/2026/12/13',
      'メモ 2026/12/13/鍵',
      '共有/2026/12/13',
      '仕事▶/共有 資料/山田 太郎/鍵',
      '原本｜/共有 会計/領収書'
    ]) {
      expect(podShownName(displayName, new Set()), displayName).toBeNull()
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: 'person@example.test' })
    }
  })

  it('keeps a name with spaces around its slash, or one slash between two words', () => {
    for (const displayName of ['A / B', 'R&D/営業', '開発/営業', '仕事 / 個人']) {
      expect(podShownName(displayName, new Set()), displayName).toBe(displayName)
      const [claude] = project((snapshot) => {
        Object.assign(snapshot.claude.accounts[0], { displayName })
      })
      expect(rows(claude)[0], displayName).toMatchObject({ name: displayName })
    }
  })

  it('shows an email only with exactly one @ and something on each side (Sol B2, Astra m3)', () => {
    for (const email of ['@', 'user@', '@example.com', 'a@@b', 'a@b@c', ' @ ', 'a@ b']) {
      expect(podShownEmail(email, new Set()), email).toBeNull()
    }
    for (const email of ['person@example.test', 'a@b', '山田@例え.jp']) {
      expect(podShownEmail(email, new Set()), email).toBe(email)
    }
  })
})

describe('two logins of one name', () => {
  it('can’t be picked where name and second line read the same, and are named apart otherwise', () => {
    const [same] = project((snapshot) => {
      for (const account of snapshot.claude.accounts) {
        Object.assign(account, { displayName: '仕事', organizationName: null })
      }
    })
    expect(rows(same).map(({ name, detail, blocked }) => [name, detail, blocked])).toEqual([
      ['仕事', 'person@example.test', null],
      ['仕事', 'person@example.test', 'same-name'],
      ['システム既定', null, null]
    ])
    const [apart] = project((snapshot) => {
      for (const account of snapshot.claude.accounts) {
        Object.assign(account, { displayName: '仕事' })
      }
      Object.assign(snapshot.claude.accounts[1], { email: 'second@example.test' })
    })
    expect(rows(apart).map(({ detail, blocked }) => [detail, blocked])).toEqual([
      ['person@example.test', null],
      ['second@example.test', null],
      [null, null]
    ])
  })
})

describe('Gemini’s card while the saved logins are compared', () => {
  const twoLogins = (cache: Record<string, unknown> | null) => (snapshot: HostUsageSnapshot) => {
    Object.assign(snapshot.rateLimits, {
      antigravityAccounts: [
        snapshot.rateLimits.antigravityAccounts[0],
        {
          accountId: 'ag-account-66',
          email: 'second@example.test',
          active: false,
          selected: false,
          rateLimits: cache && {
            ...snapshot.rateLimits.antigravity,
            buckets: [],
            session: { usedPercent: 81, windowMinutes: 300, resetsAt: NOW + 60 * MINUTE },
            ...cache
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

  it('never shows the Gemini CLI’s reading for the login in use', () => {
    const [, , gemini] = project(
      (snapshot) => {
        twoLogins(null)(snapshot)
        Object.assign(snapshot.rateLimits.antigravity, {
          session: null,
          weekly: null,
          buckets: [],
          status: 'idle'
        })
        Object.assign(snapshot.rateLimits.gemini, {
          status: 'ok',
          weekly: { usedPercent: 91, windowMinutes: 10_080, resetsAt: NOW + 60 * MINUTE },
          updatedAt: NOW
        })
      },
      { listed, switchable: true }
    )
    expect(gemini).toMatchObject({ state: 'loading', groups: [] })
    expect(rows(gemini)[0]).toMatchObject({ active: true, state: 'loading', session: null })
    // The plain card (no comparison) still falls back to it.
    const [, , plain] = project((snapshot) => {
      Object.assign(snapshot.rateLimits.antigravity, {
        session: null,
        weekly: null,
        buckets: [],
        status: 'idle'
      })
      Object.assign(snapshot.rateLimits.gemini, {
        status: 'ok',
        weekly: { usedPercent: 91, windowMinutes: 10_080, resetsAt: NOW + 60 * MINUTE },
        updatedAt: NOW
      })
    })
    expect(plain.groups[0].windows[0].usedPercent).toBe(91)
  })

  it('shows a saved login’s cached reading only when nothing says it is someone else’s', () => {
    const cached = (cache: Record<string, unknown>) =>
      rows(project(twoLogins(cache), { listed, switchable: true })[2])[1]
    expect(cached({ usageMetadata: undefined })).toMatchObject({ state: 'ready', session: 81 })
    expect(
      cached({ usageMetadata: { account: { id: 'ag-account-66', email: 'second@example.test' } } })
    ).toMatchObject({ session: 81 })
    expect(
      cached({ usageMetadata: { account: { id: 'ag-account-55', email: 'person@example.test' } } })
    ).toMatchObject({ state: 'unread', session: null })
    expect(cached({ usageMetadata: { unverifiableOwner: true } })).toMatchObject({
      state: 'unread',
      session: null
    })
  })

  it('says which login new launches put back when agy’s moved off the selected one', () => {
    const [, , gemini] = project(
      (snapshot) => {
        twoLogins(null)(snapshot)
        snapshot.rateLimits.antigravityAccounts[0].selected = false
        Object.assign(snapshot.rateLimits.antigravityAccounts[1], { selected: true })
      },
      { listed: { ...listed, restoresSelectionAtLaunch: true }, switchable: true }
    )
    expect(rows(gemini).map(({ name, detail }) => [name, detail])).toEqual([
      ['person@example.test', 'いまのログイン'],
      ['second@example.test', '次の起動で使われます']
    ])
  })
})
