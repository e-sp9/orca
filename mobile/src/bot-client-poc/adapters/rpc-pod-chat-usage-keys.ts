// The keys the usage sheet holds for the logins it may switch to. Each is an opaque handle issued
// here (`login-7`), never a host id or anything made from one; only this adapter's memory maps it
// back, and only for as long as the connection that listed the login lasts. A new connection (or a
// new host) starts over, and a login gone from the host's list takes its key with it, so an old
// key names nothing rather than someone else.
import type { PodUsageProviderId } from '../core/pod-usage-model'

/** A login on the host: a saved account's id, or null for System default. */
export type PodAccountRef = { provider: PodUsageProviderId; accountId: string | null }

/** Issues the key for a login of the connection being read. */
export type PodAccountKeyIssuer = (ref: PodAccountRef) => string

export function createPodUsageAccountKeys() {
  /** The connection the keys belong to (the client's generation). */
  let connection: unknown = Symbol('none')
  let issued = 0
  const byLogin = new Map<string, string>()
  const byKey = new Map<string, PodAccountRef>()

  const loginOf = (ref: PodAccountRef) => JSON.stringify([ref.provider, ref.accountId])

  const forget = (key: string) => {
    const ref = byKey.get(key)
    if (ref) {
      byLogin.delete(loginOf(ref))
      byKey.delete(key)
    }
  }

  return {
    /** The issuer for the connection `generation` names; a different one forgets every key. */
    issuer(generation: unknown): PodAccountKeyIssuer {
      if (generation !== connection) {
        connection = generation
        byLogin.clear()
        byKey.clear()
      }
      return (ref) => {
        const login = loginOf(ref)
        const known = byLogin.get(login)
        if (known) {
          return known
        }
        issued += 1
        const key = `login-${issued}`
        byLogin.set(login, key)
        byKey.set(key, { provider: ref.provider, accountId: ref.accountId })
        return key
      }
    },
    /** The login a key names, while its connection lasts. */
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
    }
  }
}

export type PodUsageAccountKeys = ReturnType<typeof createPodUsageAccountKeys>
