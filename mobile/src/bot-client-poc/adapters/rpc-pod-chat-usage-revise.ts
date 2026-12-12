// Each provider's list of logins as the sheet gets it: a revision that moves whenever what a
// question before a switch relies on changes (who the list shows, what the host's roster behind it
// says), never for numbers alone; whether the list is held; and, while held, whether the read that
// would settle it failed with nothing reading it again on its own.
import { podUsageRosterMark } from '../core/pod-usage-accounts'
import type { PodUsageProvider, PodUsageProviderId } from '../core/pod-usage-model'

export function createPodUsageRevisions(deps: {
  /** What the list relies on beyond its rows: the provider's roster in force, as text. */
  rosterMark: (provider: PodUsageProviderId) => string
  held: (provider: PodUsageProviderId) => boolean
  checkFailed: (provider: PodUsageProviderId) => boolean
}) {
  const revisions: Record<PodUsageProviderId, number> = { claude: 0, chatgpt: 0, gemini: 0 }
  const marks: Record<PodUsageProviderId, string | null> = {
    claude: null,
    chatgpt: null,
    gemini: null
  }

  /** Each list with its revision (moved for every list when `all`: a frame PodChat couldn't take,
   *  or a stream opened) and whether it is held. */
  const revise = (providers: readonly PodUsageProvider[], all = false) =>
    providers.map((provider) => {
      const mark = [podUsageRosterMark(provider.accounts), deps.rosterMark(provider.id)].join('\n')
      if (all || mark !== marks[provider.id]) {
        marks[provider.id] = mark
        revisions[provider.id] += 1
      }
      return provider.accounts
        ? {
            ...provider,
            accounts: {
              ...provider.accounts,
              revision: revisions[provider.id],
              held: deps.held(provider.id),
              checkFailed: deps.checkFailed(provider.id)
            }
          }
        : provider
    })

  return {
    revise,
    /** The lists again, where any one's revision or held state moved; null where none did. */
    again(providers: readonly PodUsageProvider[]): readonly PodUsageProvider[] | null {
      const next = revise(providers)
      const moved = next.some(
        (provider, index) =>
          provider.accounts?.held !== providers[index].accounts?.held ||
          provider.accounts?.checkFailed !== providers[index].accounts?.checkFailed ||
          provider.accounts?.revision !== providers[index].accounts?.revision
      )
      return moved ? next : null
    }
  }
}
