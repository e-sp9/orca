// What the usage sheet may call a login, and who is signed in to it. A name or an email is cleaned
// of control and direction marks; a given name, organisation or workspace that is a host id (an
// account, organisation, provider or workspace id), looks like one, names a folder anywhere in it or
// one of the host's internal names is never shown (the caller moves on to the next name in line).
// Who is signed in (email, organisation, provider and workspace ids, and for a saved Claude account
// that runs on System default's login, System default's) is compared inside the adapter only, never
// shown.
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../src/shared/agent-accounts/host-system-default-usage'
import type { PodUsageRoster } from './rpc-pod-chat-usage-wire'

/** Control characters, direction marks and invisible joiners: a name could reorder or hide words. */
function hidden(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xad ||
    code === 0x61c ||
    code === 0x180e ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  )
}

const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f-]{20,})$/i
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
/**
 * A folder, at the start or after a space, a mark or a bracket (`作業先=/Users/…`, `個人用：/…`,
 * `仕事・/…`, `保存先→/…`): any absolute path (`/example`, `/Users/…`, `//server/…`), a home folder
 * (`~/…`, `~someone/…`), a Windows drive (`C:\…`) or share (`\\server\…`).
 */
const PATH =
  /(?:^|[\s=:;,|(){}[\]<>"'`“”‘’：；，、。（）［］｛｝〈〉《》「」『』【】＝・･→⇒➡])(?:\/(?=\S)|~[^\s\\/]*[\\/]|[A-Za-z]:[\\/]|\\\\)/
/**
 * A folder anywhere, whatever comes before it (`仕事▶/Users/…`, `領収書→/home/太郎/…`, `組織#C:\…`),
 * its folders named in any script and with spaces inside them (`/共有 資料/山田 太郎/鍵`): two
 * slashes or more, each with no space either side (`x/Users/demo`; `A / B` and `R&D/営業` are
 * names), a hidden folder (`/.config`), a home folder (`~/`, `~someone/`), a Windows drive (`C:\`,
 * `C:/`) or share (`\\server\`). A name of two slashes with no space either side can't be told
 * from a folder, so it isn't shown either (`営業/開発/企画`, `2026/12/13作成`): the folder wins.
 */
const PATH_ANYWHERE = [
  /\S\/\S(?:[^/\\]*\S)?\/\S/u,
  /\/\.[^\s/\\.]/u,
  /~[^\s/\\~]*[\\/]/u,
  /[A-Za-z]:\\/,
  /(?:^|[^A-Za-z0-9])[A-Za-z]:\//,
  /\\\\[^\s/\\]+\\/u
]

/** A date standing as a word of its own (`2026/12/13 作成`, `作成 2026/1/5`): no folder. One
 *  inside a folder (`/backup/2026/12/13`, `メモ 2026/12/13/鍵`) or run into a word isn't one. */
const DATE_WORD = /(^|\s)\d{4}\/\d{1,2}\/\d{1,2}(?=\s|$)/gu

/** The text names a folder somewhere in it. */
function namesFolder(label: string): boolean {
  const undated = label.replace(DATE_WORD, '$1')
  return PATH.test(undated) || PATH_ANYWHERE.some((pattern) => pattern.test(undated))
}

/** The host's own names for its parts, which the phone's screens never show. */
const INTERNAL = /orca|codex|antigravity/i

/** A name or an email as the sheet may show it; null when nothing readable is left. */
export function podLoginLabel(value: string | null | undefined, max = 120): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const cleaned = Array.from(value, (char) => (hidden(char.codePointAt(0) ?? 0) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned ? cleaned.slice(0, max) : null
}

/** A login's given name, or an organisation or workspace name, as the sheet may show it: never one
 *  that is a host id (`ids`, lower case), looks like one, names a folder or one of the host's
 *  internal names. */
export function podShownName(
  value: string | null | undefined,
  ids: ReadonlySet<string>
): string | null {
  const label = podLoginLabel(value)
  if (
    !label ||
    namesId(label, ids) ||
    ID_LIKE.test(label) ||
    UUID.test(label) ||
    namesFolder(label) ||
    INTERNAL.test(label)
  ) {
    return null
  }
  return label
}

/**
 * A login's email as the sheet shows it. The email is the owner's own sign-in name and is shown as
 * it is, even in the rare case that a real address contains one of the host's internal names (an
 * address at a domain of that name): it is the person's address, never an internal id, and the sheet
 * alone shows it. Anything that isn't an address is not shown (and, for Claude's System default,
 * never says a login is there): not exactly one @ with something on each side of it (`@`, `user@`,
 * `@example.com`, `a@@b`), a space or a control or direction mark anywhere in it, a slash or
 * backslash (`local@/Users/me/.config`), an id, a folder.
 */
export function podShownEmail(
  value: string | null | undefined,
  ids: ReadonlySet<string>
): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  const label = podLoginLabel(trimmed, 254)
  if (
    !label ||
    label !== trimmed ||
    !addressShaped(label) ||
    /[\s/\\]/.test(label) ||
    ids.has(label.toLowerCase()) ||
    UUID.test(label) ||
    namesFolder(label)
  ) {
    return null
  }
  return label
}

/** Exactly one @, with something before it and after it. */
function addressShaped(label: string): boolean {
  const at = label.indexOf('@')
  return at > 0 && at === label.lastIndexOf('@') && at < label.length - 1
}

/** The label is one of the host's ids, or holds one long enough to be one (`prov-acct-9 (work)`). */
function namesId(label: string, ids: ReadonlySet<string>): boolean {
  const lowered = label.toLowerCase()
  for (const id of ids) {
    if (lowered === id || (id.length >= 8 && lowered.includes(id))) {
      return true
    }
  }
  return false
}

const lower = (value: string | null | undefined) => value?.trim().toLowerCase() || null

/** Every id a roster carries (accounts, organisations, providers' and workspaces' own), in lower
 *  case, with the host's System default usage keys: none is ever a name on the sheet. */
export function podKnownIds(roster: PodUsageRoster): Set<string> {
  const ids = [
    ...roster.accounts.flatMap((account) => [
      account.id,
      account.organizationUuid,
      account.providerAccountId,
      account.workspaceAccountId
    ]),
    roster.systemDefaultOrganizationUuid,
    roster.systemDefault?.providerAccountId,
    ...Object.values(HOST_SYSTEM_DEFAULT_USAGE_IDS)
  ]
  return new Set(ids.flatMap((id) => (lower(id) ? [lower(id) ?? ''] : [])))
}

/** Who is signed in to a saved account: compared inside the adapter, never shown. A saved Claude
 *  account that runs on System default's login is whoever is signed in there too. */
export function podSavedIdentity(
  provider: 'claude' | 'codex',
  account: PodUsageRoster['accounts'][number],
  roster: PodUsageRoster
): (string | null)[] {
  if (provider === 'claude') {
    const own = [lower(account.email), account.organizationUuid ?? null]
    return account.runsOnSystemDefault === true
      ? [...own, ...podSystemIdentity('claude', roster)]
      : own
  }
  return [
    lower(account.email),
    account.providerAccountId ?? null,
    account.workspaceAccountId ?? null
  ]
}

/** Who is signed in to System default: compared inside the adapter, never shown. */
export function podSystemIdentity(
  provider: 'claude' | 'codex',
  roster: PodUsageRoster
): (string | null)[] {
  return provider === 'claude'
    ? [lower(roster.systemDefaultEmail), roster.systemDefaultOrganizationUuid ?? null]
    : [
        lower(roster.systemDefault?.email),
        roster.systemDefault?.providerAccountId ?? null,
        roster.systemDefault?.workspaceLabel ?? null
      ]
}

/** The host holds a login at ChatGPT's System default of a kind its contract names (not none, one
 *  of a kind PodChat doesn't know, nor one it can't tell); an older host that names no kind is
 *  taken at its word. */
export function podCodexSystemSignedIn(roster: PodUsageRoster): boolean {
  const authKind = roster.systemDefault?.authKind
  return (
    roster.systemDefault?.hasAuth === true &&
    (authKind === undefined || authKind === 'oauth' || authKind === 'api-key')
  )
}
