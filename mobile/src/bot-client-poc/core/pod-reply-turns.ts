// Which journal turn each bot text row belongs to, and how that turn ended, taken while
// projectPodMessages lays the rows out: before it hides quiet rows (NO_REPLY), which would leave a
// turn's progress looking like its answer. Pure, so the rules are tested with the projection.
import { compareAgentJournalItems } from '../../../../src/shared/agent-session/journal/agent-session-journal-position'
import type { AgentSessionLatestTurn } from '../../../../src/shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnLifecycle } from '../../../../src/shared/agent-session/journal/agent-journal-turn-lifecycle'
import type { PodMessage, PodReplyTurn } from './pod-chat-model'

type PodTurnEnd = Pick<AgentJournalTurnLifecycle, 'state' | 'outcome'>

/**
 * A turn the journal records as finished well: `completed`, with the provider's verdict `success`
 * or none at all (an older provider or host, whose history reads as before). `interrupted` and
 * `unverifiable` never are, nor a `completed` turn whose verdict is a Stop, a fault, a newer send
 * taking its place, or one this client doesn't know: what it said is progress, not an answer.
 */
function endedWell(turn: PodTurnEnd): boolean {
  return turn.state === 'completed' && (turn.outcome === undefined || turn.outcome === 'success')
}

/**
 * What the open chat has seen of the turns its bot replies are in, kept through every update,
 * re-read and reset of the chat: the turn of each reply that names none, and how each of those
 * turns last stood by its record or the host's `latestTurn`. A re-read page can leave a long turn's
 * record out while a newer turn takes `latestTurn`; the turn's rows would then read as an answer,
 * though the chat last saw it running, or stopped short. Only turns of replies still loaded, and
 * the one the host names, are kept.
 */
export type PodTurnsSeen = {
  /** By item id: the turn of each reply whose row names none (`unknown`, or no scope). */
  rows: ReadonlyMap<string, string>
  /** By turn item id. */
  ends: ReadonlyMap<string, PodTurnEnd>
}

export const NO_TURNS_SEEN: PodTurnsSeen = { rows: new Map(), ends: new Map() }

/** `seen` once the chat holds `items` and the host names `newest` as its newest turn. */
export function podTurnsSeen(
  seen: PodTurnsSeen,
  items: ReadonlyMap<string, AgentJournalRenderItem>,
  newest: AgentSessionLatestTurn | null | undefined
): PodTurnsSeen {
  const records = new Map<string, PodTurnEnd>()
  const kept = new Set<string>()
  const ordered: AgentJournalRenderItem[] = []
  for (const item of items.values()) {
    if (item.agentId !== undefined) {
      continue
    }
    const scope = item.turnScope
    if (item.body.kind === 'turn') {
      records.set(item.itemId, item.body)
      ordered.push(item)
    } else if (item.body.kind === 'message' && item.body.role === 'assistant') {
      if (scope?.kind === 'turn') {
        kept.add(scope.turnItemId)
      } else if (scope?.kind !== 'thread') {
        ordered.push(item)
      }
    }
  }
  ordered.sort((a, b) => compareAgentJournalItems(a, b) || a.itemId.localeCompare(b.itemId))
  // As podReplyTurnRows places them: in the latest turn started before the reply.
  let latest = newest && !items.has(newest.itemId) ? newest.itemId : null
  const rows = new Map<string, string>()
  for (const item of ordered) {
    if (item.body.kind === 'turn') {
      latest = item.itemId
      continue
    }
    const turnId = seen.rows.get(item.itemId) ?? latest
    if (turnId !== null) {
      rows.set(item.itemId, turnId)
      kept.add(turnId)
    }
  }
  if (newest) {
    records.set(newest.itemId, newest.turn)
    kept.add(newest.itemId)
  }
  const ends = new Map<string, PodTurnEnd>()
  for (const turnId of kept) {
    const end = records.get(turnId) ?? seen.ends.get(turnId)
    if (end) {
      ends.set(turnId, end)
    }
  }
  return { rows, ends }
}

/** Two projections' turns tell every row the same: its turn, how it ended, and its answer. */
export function samePodReplyTurns(
  a: ReadonlyMap<string, PodReplyTurn> | undefined,
  b: ReadonlyMap<string, PodReplyTurn> | undefined
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b || a.size !== b.size) {
    return false
  }
  for (const [rowId, turn] of a) {
    const other = b.get(rowId)
    if (
      other?.id !== turn.id ||
      other.end !== turn.end ||
      other.answerId !== turn.answerId ||
      other.guessed !== turn.guessed
    ) {
      return false
    }
  }
  return true
}

/**
 * `newest` is the host's newest turn of the whole journal (`latestTurn`, absent from older hosts).
 * What it says of that turn outranks the record loaded for it, and stands in for a record the page
 * left out: a long turn's record falls off a re-read page that still holds its rows, and a row that
 * names no turn there falls in it, the one turn started before every item loaded. `seen` is what
 * the chat saw of its turns before (podTurnsSeen), for a turn neither the page nor the host shows.
 */
export function podReplyTurnRows(
  newest: AgentSessionLatestTurn | null | undefined,
  items: ReadonlyMap<string, AgentJournalRenderItem>,
  seen: PodTurnsSeen = NO_TURNS_SEEN
) {
  /** The journal turn of each bot text row, by its index among the rows laid out. */
  const rowTurns = new Map<number, string>()
  /** Whether each turn the journal holds finished well, by its item id. */
  const finished = new Map<string, boolean>()
  // A row that doesn't name its turn falls in the latest turn started before it.
  let latest: string | null = newest && !items.has(newest.itemId) ? newest.itemId : null
  return {
    /** Each of the session's own items, oldest first. */
    item(item: AgentJournalRenderItem): void {
      if (item.body.kind === 'turn') {
        latest = item.itemId
        finished.set(item.itemId, endedWell(item.body))
      }
    },
    /** A row of `item`, at `index` among the rows: a bot text row is in a turn. */
    row(item: AgentJournalRenderItem, row: PodMessage, index: number): void {
      if (row.kind !== 'text' || row.role !== 'assistant') {
        return
      }
      const scope = item.turnScope
      const turnId =
        scope?.kind === 'turn'
          ? scope.turnItemId
          : scope?.kind === 'thread'
            ? null
            : (seen.rows.get(item.itemId) ?? latest)
      if (turnId !== null) {
        rowTurns.set(index, turnId)
      }
    },
    /** By the id of each row shown: its turn, with its end read from the turn's record and its last
     *  text row in `shown` (null where the row is hidden). Only `running` (the turn under way), or
     *  the host's newest turn while it runs, is running; a turn that stopped short is `stopped`,
     *  whatever its rows say, and so is one the chat last saw running before a newer turn took its
     *  place; a turn neither the journal loaded, nor the host names, nor the chat saw is judged by
     *  its rows alone (`guessed`). */
    turns(
      shown: readonly (PodMessage | null)[],
      running: string | null
    ): ReadonlyMap<string, PodReplyTurn> {
      if (newest) {
        finished.set(newest.itemId, endedWell(newest.turn))
      }
      const hostRunning = newest?.turn.state === 'running' ? newest.itemId : null
      const lastRow = new Map<string, number>()
      for (const [index, turnId] of rowTurns) {
        lastRow.set(turnId, index)
      }
      const turns = new Map<string, PodReplyTurn>()
      for (const [turnId, index] of lastRow) {
        const before = seen.ends.get(turnId)
        const well = finished.get(turnId) ?? (before === undefined ? undefined : endedWell(before))
        const end: PodReplyTurn['end'] =
          turnId === running || turnId === hostRunning
            ? 'running'
            : well === false
              ? 'stopped'
              : shown[index]
                ? 'answered'
                : 'quiet'
        const turn: PodReplyTurn = {
          id: turnId,
          end,
          answerId: end === 'answered' ? (shown[index]?.id ?? null) : null
        }
        if (well === undefined) {
          turn.guessed = true
        }
        turns.set(turnId, turn)
      }
      const byRow = new Map<string, PodReplyTurn>()
      for (const [index, turnId] of rowTurns) {
        const row = shown[index]
        const turn = turns.get(turnId)
        if (row && turn) {
          byRow.set(row.id, turn)
        }
      }
      return byRow
    }
  }
}
