// How the rosters in force are shown and read, apart from which roster is in force and since when
// (rpc-pod-chat-usage-roster): Gemini's own list (or a switch's answer) shown over Gemini's roster
// in force while newer than it, unless that roster names more than one login in use; who the host's
// own slot uses; Gemini's login selected for new launches; and each provider's roster as text, for
// telling a change.
import type { AntigravityAccountState } from '../../accounts/provider-account-operations'
import type { PodUsageProviderId } from '../core/pod-usage-model'
import type { PodUsageRosterParts } from './rpc-pod-chat-usage-compose'

/** Gemini's own list or a switch's answer: who agy is signed in to and who is selected, and when
 *  it was asked. */
export type PodUsageGoogleList = { state: AntigravityAccountState; at: number }

/** A provider's roster as text, for telling a change; Gemini's without its logins' readings. */
export function podRosterKey(parts: PodUsageRosterParts, id: PodUsageProviderId): string {
  if (id !== 'gemini') {
    return JSON.stringify(parts[id])
  }
  const { accounts, target } = parts.gemini
  return JSON.stringify([
    target,
    accounts.kind === 'ok'
      ? accounts.value.map((entry) => [entry.accountId, entry.active, entry.selected, entry.email])
      : accounts.kind
  ])
}

/** The rosters as shown: Gemini's own list over the roster in force (put in force at `geminiAt`)
 *  while newer than it, unless that roster names more than one login in use. */
export function podRosterView(
  base: PodUsageRosterParts | null,
  google: PodUsageGoogleList | null,
  geminiAt: number
): PodUsageRosterParts | null {
  const accounts = base?.gemini.accounts
  if (
    !base ||
    !google ||
    google.at <= geminiAt ||
    accounts?.kind !== 'ok' ||
    accounts.value.filter((entry) => entry.active).length > 1
  ) {
    return base
  }
  const { activeAccountId, selectedAccountId } = google.state
  // Selected only where the snapshot says who is: the host marks the selected login alone and
  // leaves the others out, an older host leaves out every one.
  const saysSelected = accounts.value.some((entry) => entry.selected !== undefined)
  const value = accounts.value.map((entry) => ({
    ...entry,
    active: entry.accountId === activeAccountId,
    selected: saysSelected ? entry.accountId === selectedAccountId : undefined
  }))
  return { ...base, gemini: { ...base.gemini, accounts: { kind: 'ok', value } } }
}

/** The login the host's own slot uses by the rosters as shown (null: System default); undefined
 *  where they can't tell. */
export function podRosterInUse(
  shown: PodUsageRosterParts | null,
  id: PodUsageProviderId
): string | null | undefined {
  if (!shown) {
    return undefined
  }
  if (id === 'gemini') {
    const accounts = shown.gemini.accounts
    const actives = accounts.kind === 'ok' ? accounts.value.filter((entry) => entry.active) : []
    return actives.length === 1 ? actives[0].accountId : undefined
  }
  const roster = shown[id].roster
  if (roster.kind !== 'ok') {
    return undefined
  }
  const { activeAccountIdsByRuntime, activeAccountId } = roster.value
  return activeAccountIdsByRuntime ? activeAccountIdsByRuntime.host : activeAccountId
}

/** Gemini's login selected for new launches, by the rosters as shown (or its own list where the
 *  snapshot says nobody); undefined where neither tells. */
export function podRosterSelected(
  shown: PodUsageRosterParts | null,
  google: PodUsageGoogleList | null
): string | null | undefined {
  const accounts = shown?.gemini.accounts
  const entries = accounts?.kind === 'ok' ? accounts.value : []
  if (entries.some((entry) => entry.selected !== undefined)) {
    return entries.find((entry) => entry.selected)?.accountId ?? null
  }
  return google?.state.selectedAccountId
}
