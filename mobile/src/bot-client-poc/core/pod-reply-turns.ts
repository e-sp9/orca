// Which journal turn each bot text row belongs to, and how that turn ended, taken while
// projectPodMessages lays the rows out: before it hides quiet rows (NO_REPLY), which would leave a
// turn's progress looking like its answer. Pure, so the rules are tested with the projection.
import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnLifecycle } from '../../../../src/shared/agent-session/journal/agent-journal-turn-lifecycle'
import type { PodMessage, PodReplyTurn } from './pod-chat-model'

/**
 * A turn the journal records as finished well: `completed`, with the provider's verdict `success`
 * or none at all (an older provider or host, whose history reads as before). `interrupted` and
 * `unverifiable` never are, nor a `completed` turn whose verdict is a Stop, a fault, a newer send
 * taking its place, or one this client doesn't know: what it said is progress, not an answer.
 */
function endedWell(turn: Pick<AgentJournalTurnLifecycle, 'state' | 'outcome'>): boolean {
  return turn.state === 'completed' && (turn.outcome === undefined || turn.outcome === 'success')
}

export function podReplyTurnRows() {
  /** The journal turn of each bot text row, by its index among the rows laid out. */
  const rowTurns = new Map<number, string>()
  /** Whether each turn the journal holds finished well, by its item id. */
  const finished = new Map<string, boolean>()
  // A row that doesn't name its turn falls in the latest turn started before it.
  let latest: string | null = null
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
        scope?.kind === 'turn' ? scope.turnItemId : scope?.kind === 'thread' ? null : latest
      if (turnId !== null) {
        rowTurns.set(index, turnId)
      }
    },
    /** By the id of each row shown: its turn, with its end read from the turn's record and its last
     *  text row in `shown` (null where the row is hidden). Only `running` (the turn under way) is
     *  running; a turn that stopped short is `stopped`, whatever its rows say; a turn the journal
     *  holds no record of is judged by its rows alone. */
    turns(
      shown: readonly (PodMessage | null)[],
      running: string | null
    ): ReadonlyMap<string, PodReplyTurn> {
      const lastRow = new Map<string, number>()
      for (const [index, turnId] of rowTurns) {
        lastRow.set(turnId, index)
      }
      const turns = new Map<string, PodReplyTurn>()
      for (const [turnId, index] of lastRow) {
        const end: PodReplyTurn['end'] =
          turnId === running
            ? 'running'
            : finished.get(turnId) === false
              ? 'stopped'
              : shown[index]
                ? 'answered'
                : 'quiet'
        turns.set(turnId, {
          id: turnId,
          end,
          answerId: end === 'answered' ? (shown[index]?.id ?? null) : null
        })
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
