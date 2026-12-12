// What the rosters said of one switch from the moment it was sent: whether the provider only ever
// went from the login in use before to the one switched to (or stayed put), and that login stayed
// listed and signed in as it was when the switch was sent. A frame from the PC moving the provider
// to a third login, back from the one switched to, or removing or re-signing it, is said as
// something else having happened, whatever the host's answer says. So is any answer asked since
// the switch was sent (the switch's own, a read back, Gemini's own list) naming the login switched
// to signed in as someone else or not at all, even one the rosters didn't take because something
// newer had moved them already. For Gemini, the login selected for new launches is checked too: the
// one switched to where new launches put it back, unchanged after a refusal.
import type { PodUsageProviderId } from '../core/pod-usage-model'

/** Where the switch stands by the rosters as shown: the login switched to is in use, the one in use
 *  before still is (and nothing moved meanwhile), or anything else. */
export type PodSwitchVerdict = 'target' | 'before' | 'other'

type Watched = {
  id: PodUsageProviderId
  target: string | null
  before: string | null | undefined
  /** The switch's own number on the adapter's clock: answers asked since count. */
  sentAt: number
  /** Who was signed in to the login switched to, when the switch was sent. */
  identity: string | null
  /** Gemini's login selected for new launches, when the switch was sent. */
  selected: string | null | undefined
  seenTarget: boolean
  interfered: boolean
}

export function createPodUsageSwitchWatch(rosters: {
  inUse: (id: PodUsageProviderId) => string | null | undefined
  /** Gemini's login selected for new launches. */
  selected: () => string | null | undefined
  /** New launches put Gemini's selected login back (its own list says so). */
  restores: () => boolean
  /** Who is signed in to a login of a provider as text; null where it isn't listed. */
  identity: (id: PodUsageProviderId, accountId: string | null) => string | null
}) {
  let watched: Watched | null = null

  const observe = () => {
    if (!watched || watched.interfered) {
      return
    }
    const now = rosters.inUse(watched.id)
    const identity = rosters.identity(watched.id, watched.target)
    if (identity === null || identity !== watched.identity) {
      watched.interfered = true
    } else if (now === watched.target) {
      watched.seenTarget = true
    } else if (now !== watched.before || watched.seenTarget) {
      watched.interfered = true
    }
  }

  return {
    start(
      id: PodUsageProviderId,
      target: string | null,
      before: string | null | undefined,
      sentAt: number
    ) {
      watched = {
        id,
        target,
        before,
        sentAt,
        identity: rosters.identity(id, target),
        selected: id === 'gemini' ? rosters.selected() : undefined,
        seenTarget: false,
        interfered: false
      }
      observe()
    },
    /** The rosters as shown just changed. */
    observe,
    /** An answer asked at `asked`, taken or not, says who is signed in to each login by
     *  `identity`: one asked since the switch was sent must name the login switched to signed in
     *  as it was. */
    answered(
      asked: number,
      identity: (id: PodUsageProviderId, accountId: string | null) => string | null
    ) {
      if (!watched || watched.interfered || asked < watched.sentAt) {
        return
      }
      const named = identity(watched.id, watched.target)
      if (named === null || named !== watched.identity) {
        watched.interfered = true
      }
    },
    verdict(): PodSwitchVerdict {
      if (!watched || watched.interfered) {
        return 'other'
      }
      const now = rosters.inUse(watched.id)
      const gemini = watched.id === 'gemini'
      if (now === watched.target) {
        return gemini && rosters.restores() && rosters.selected() !== watched.target
          ? 'other'
          : 'target'
      }
      if (now === watched.before) {
        return gemini && rosters.selected() !== watched.selected ? 'other' : 'before'
      }
      return 'other'
    },
    stop() {
      watched = null
    }
  }
}
