// Which journal turn each bot text row belongs to, and how that turn ended, taken while
// projectPodMessages lays the rows out: before it hides quiet rows (NO_REPLY), which would leave a
// turn's progress looking like its answer. Pure, so the rules are tested with the projection.
import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { PodMessage, PodReplyTurn } from './pod-chat-model'

export function podReplyTurnRows() {
  /** The journal turn of each bot text row, by its index among the rows laid out. */
  const rowTurns = new Map<number, string>()
  // A row that doesn't name its turn falls in the latest turn started before it.
  let latest: string | null = null
  return {
    /** Each of the session's own items, oldest first. */
    item(item: AgentJournalRenderItem): void {
      if (item.body.kind === 'turn') {
        latest = item.itemId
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
    /** By the id of each row shown: its turn, with its end read from the turn's last text row in
     *  `shown` (null where the row is hidden). Only `running` (the turn under way) is running. */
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
        const answer = turnId === running ? null : shown[index]
        turns.set(turnId, {
          id: turnId,
          end: turnId === running ? 'running' : answer ? 'answered' : 'quiet',
          answerId: answer?.id ?? null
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
