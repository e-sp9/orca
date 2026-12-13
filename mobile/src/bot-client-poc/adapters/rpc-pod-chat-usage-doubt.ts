// What holds a provider whose rosters disagree, apart from the stream opening or a frame PodChat
// couldn't take (rpc-pod-chat-usage-roster): a frame or answer that couldn't be placed against the
// other holds it from that frame on, until a roster asked or arrived after it is put in force.
// - A hold that is already there keeps its start while the same frame repeats.
// - A read that lifts a hold where the stream's roster still says otherwise notes that
//   disagreement (the stream's roster and the one in force, when, how many reads in a row found
//   it). A frame repeating it holds the provider again only after a pause, unless the stream's
//   roster takes back a login the one in force lets one switch to: that frame may be the host's
//   newest word, so it holds at once, whatever was noted. A list or a switch's answer the stream
//   contradicts since it was asked is held whatever was noted, unless that very answer settled the
//   hold (it was asked after the hold's frame, and is counted) and the stream takes back nothing.
// - Once reads found the same disagreement a few times in a row, the last one leaves the provider
//   held, and none is asked on its own any more: it stays held until the two agree or either moves
//   (今すぐ更新 and the sheet opening still read it). 今すぐ更新, asked by the person, lifts it where
//   the stream's roster takes back no login the one in force lets one switch to (the stream is the
//   older of the two there, and every login the list offers is one the stream offers too); the same
//   frame holds it again only after a pause, and no read is asked on its own for it.
// - What was noted is forgotten as soon as the two agree, either one moves, or the stream opens or
//   closes: it counts only while that same disagreement lasts on that stream.
import { POD_USAGE_PROVIDERS, type PodUsageProviderId } from '../core/pod-usage-model'

/** After a read lifted a hold with a roster the stream still contradicts, the same disagreement
 *  holds the provider again from a frame only this long after (at once where the stream takes back
 *  a login); reads that found it this many times in a row leave the provider held, and none is asked
 *  on its own any more. */
export const POD_USAGE_RECHECK_GAP_MS = 60_000
export const POD_USAGE_RECHECK_LIMIT = 3

type PerProvider<T> = Record<PodUsageProviderId, T>
type Noted = { stream: string; roster: string; at: number; count: number }

const perProvider = <T>(value: T): PerProvider<T> => ({
  claude: value,
  chatgpt: value,
  gemini: value
})

export function createPodUsageDoubts(rosters: {
  /** The stream's own last roster of a provider as text; null or undefined where it isn't known
   *  (none yet on this stream). */
  stream: (id: PodUsageProviderId) => string | null | undefined
  /** The roster in force of a provider as text; null before any. */
  inForce: (id: PodUsageProviderId) => string | null
}) {
  /** When a frame or answer that couldn't be placed arrived; null when none holds the provider. */
  const doubt = perProvider<number | null>(null)
  const noted = perProvider<Noted | null>(null)

  const exhausted = (id: PodUsageProviderId) => (noted[id]?.count ?? 0) >= POD_USAGE_RECHECK_LIMIT

  return {
    /** The roster in force and the stream's (`streamKey`) differ, from `since`: hold the provider,
     *  unless a hold already waits, or (not `always`) a read just lifted the same disagreement. */
    disagree(id: PodUsageProviderId, since: number, streamKey: string, always = false) {
      const roster = rosters.inForce(id)
      if (doubt[id] !== null || roster === null) {
        return
      }
      const lifted = noted[id]
      if (
        !always &&
        lifted &&
        lifted.stream === streamKey &&
        lifted.roster === roster &&
        Date.now() - lifted.at < POD_USAGE_RECHECK_GAP_MS
      ) {
        return
      }
      doubt[id] = since
    },
    /** A roster asked or arrived at `at` was just put in force: a hold from before is lifted where
     *  the stream agrees; where it still disagrees, lifted and noted, unless reads found the same
     *  one often enough already and the person didn't ask for this read (`forced`, 今すぐ更新, where
     *  the stream's roster takes back no login this one lets one switch to). True where it settled
     *  a hold so. */
    settle(id: PodUsageProviderId, at: number, forced = false): boolean {
      const held = doubt[id]
      const roster = rosters.inForce(id)
      if (held === null || at <= held || roster === null) {
        return false
      }
      const stream = rosters.stream(id)
      if (stream == null || stream === roster) {
        doubt[id] = null
        noted[id] = null
        return true
      }
      const before = noted[id]
      const count = before?.stream === stream && before.roster === roster ? before.count + 1 : 1
      noted[id] = { stream, roster, at: Date.now(), count }
      if (count < POD_USAGE_RECHECK_LIMIT || forced) {
        doubt[id] = null
      }
      return true
    },
    /** Forgets what was noted where the stream's roster and the one in force aren't that same
     *  disagreement any more: they agree, or either one moved (or the stream's isn't known). */
    review() {
      for (const id of POD_USAGE_PROVIDERS) {
        const lifted = noted[id]
        if (
          lifted &&
          (lifted.stream !== rosters.stream(id) || lifted.roster !== rosters.inForce(id))
        ) {
          noted[id] = null
        }
      }
    },
    held: (id: PodUsageProviderId): boolean => doubt[id] !== null,
    /** A provider waits to be placed by a read still asked on its own. */
    wanted: (): boolean => POD_USAGE_PROVIDERS.some((id) => doubt[id] !== null && !exhausted(id))
  }
}
