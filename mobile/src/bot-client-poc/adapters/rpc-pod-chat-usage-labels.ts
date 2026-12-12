// What the usage sheet may call a login, and who is signed in to it. A name or an email is cleaned
// of control and direction marks; a given name, organisation or workspace that is a host id, looks
// like one, names a folder or one of the host's internal names is never shown (the caller moves on
// to the next name in line). Who is signed in (email, organisation, provider and workspace ids) is
// compared inside the adapter only, never shown.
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
/** A folder: `~/…`, `/Users/…`, `/home/…` (any `/a/…`), `C:\…`, `\\server\…`. */
const PATH = /(?:^|[\s("'])(?:~[\\/]|\/[^\s/]+\/|[A-Za-z]:[\\/]|\\\\)/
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
    ids.has(label.toLowerCase()) ||
    ID_LIKE.test(label) ||
    UUID.test(label) ||
    PATH.test(label) ||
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
 * alone shows it. Anything that isn't an address (no @, spaces, an id, a folder) is not shown.
 */
export function podShownEmail(
  value: string | null | undefined,
  ids: ReadonlySet<string>
): string | null {
  const label = podLoginLabel(value, 254)
  if (
    !label ||
    !label.includes('@') ||
    /\s/.test(label) ||
    ids.has(label.toLowerCase()) ||
    UUID.test(label) ||
    PATH.test(label)
  ) {
    return null
  }
  return label
}

const lower = (value: string | null | undefined) => value?.trim().toLowerCase() || null

/** Who is signed in to a saved account: compared inside the adapter, never shown. */
export function podSavedIdentity(
  provider: 'claude' | 'codex',
  account: PodUsageRoster['accounts'][number]
): (string | null)[] {
  return provider === 'claude'
    ? [lower(account.email), account.organizationUuid ?? null]
    : [lower(account.email), account.providerAccountId ?? null, account.workspaceAccountId ?? null]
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
