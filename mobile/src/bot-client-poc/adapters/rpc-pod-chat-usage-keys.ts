// The keys the usage sheet holds for the logins it may switch to, and the marks that tell whose
// login a provider's card reads. Each is an opaque handle issued here (`login-2-3-7`, `mark-2-4`),
// never a host id or anything made from one; only this adapter's memory maps it back. A key names
// its login only while the connection and the stream that listed it last: a new connection, a
// stream opened again or a new adapter (each has its own prefix) issue new ones, and a login gone
// from the host's list takes its key with it, so an old key names nothing rather than someone else.
// A login is its slot and who signed in to it (email, organisation, workspace): another sign-in
// behind the same saved account or System default gets a new key, so nothing seen, read or asked
// about the previous one carries over.
import type { PodUsageProviderId } from '../core/pod-usage-model'

/** A login on the host: a saved account's id, or null for System default. */
export type PodAccountRef = { provider: PodUsageProviderId; accountId: string | null }

/** A login as the snapshot names it: its slot, and who is signed in to it. */
export type PodAccountLogin = PodAccountRef & { identity: readonly (string | null)[] }

/** Issues the key for a login of the connection being read. */
export type PodAccountKeyIssuer = (login: PodAccountLogin) => string

let adapters = 0

export function createPodUsageAccountKeys() {
  adapters += 1
  const prefix = adapters
  /** The connection the keys belong to (the client's generation). */
  let connection: unknown = Symbol('none')
  /** Moves with each new connection or stream, so a key of an earlier one never matches. */
  let epoch = 0
  let issued = 0
  const byLogin = new Map<string, string>()
  const byKey = new Map<string, PodAccountRef>()
  const marks = new Map<string, string>()

  const loginOf = (login: PodAccountLogin) =>
    JSON.stringify([login.provider, login.accountId, login.identity])

  const restart = () => {
    epoch += 1
    byLogin.clear()
    byKey.clear()
  }

  const forget = (key: string) => {
    byKey.delete(key)
    for (const [login, known] of byLogin) {
      if (known === key) {
        byLogin.delete(login)
      }
    }
  }

  return {
    /** The issuer for the connection `generation` names; a different one forgets every key. */
    issuer(generation: unknown): PodAccountKeyIssuer {
      if (generation !== connection) {
        connection = generation
        restart()
      }
      return (login) => {
        const id = loginOf(login)
        const known = byLogin.get(id)
        if (known) {
          return known
        }
        issued += 1
        const key = `login-${prefix}-${epoch}-${issued}`
        byLogin.set(id, key)
        byKey.set(key, { provider: login.provider, accountId: login.accountId })
        return key
      }
    },
    /** A stream opened again: every key issued so far names nothing. */
    restart,
    /** The login a key names, while its connection and stream last. */
    resolve(generation: unknown, key: string): PodAccountRef | null {
      return generation === connection ? (byKey.get(key) ?? null) : null
    },
    /** Keeps only the provider's logins the host still lists. */
    retain(provider: PodUsageProviderId, listed: ReadonlySet<string>) {
      for (const [key, ref] of byKey) {
        if (ref.provider === provider && !listed.has(key)) {
          forget(key)
        }
      }
    },
    /** An opaque mark for whose login a card reads: the same login, the same mark, for as long as
     *  this adapter lasts (what was seen of a warning outlives a reconnect); two logins never share
     *  one. */
    markFor(slot: string): string {
      const known = marks.get(slot)
      if (known) {
        return known
      }
      const mark = `mark-${prefix}-${marks.size + 1}`
      marks.set(slot, mark)
      return mark
    }
  }
}

export type PodUsageAccountKeys = ReturnType<typeof createPodUsageAccountKeys>
