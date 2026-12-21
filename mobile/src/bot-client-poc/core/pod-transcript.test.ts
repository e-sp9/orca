import { describe, expect, it } from 'vitest'
import { podSettledSummary } from './pod-prompt-summary'
import type {
  AgentSessionLatestTurn,
  AgentSessionSubscribeEvent
} from '../../../../src/shared/agent-session/agent-session-wire'
import type { AgentJournalTurnLifecycle } from '../../../../src/shared/agent-session/journal/agent-journal-turn-lifecycle'
import type {
  AgentJournalApprovalItem,
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import {
  emptyPodTranscriptState,
  podTranscriptView,
  reducePodTranscript,
  type PodTranscriptState
} from './pod-transcript'

function item(
  itemId: string,
  sequence: number,
  body: AgentJournalItemBody,
  revision = 1
): AgentJournalRenderItem {
  return { itemId, revision, sequence, observedAt: 1000 + sequence, body }
}

const say = (role: 'user' | 'assistant', text: string): AgentJournalItemBody => ({
  kind: 'message',
  role,
  blocks: [{ type: 'text', text }]
})

const turn = (state: 'running' | 'completed'): AgentJournalItemBody => ({
  kind: 'turn',
  turnId: 't1',
  state
})

const pending = {
  state: 'pending' as const,
  selectedOptionId: null,
  resolvedBy: null,
  resolvedAt: null
}

// The view reads only items, fence and the event type; the other page fields are irrelevant here.
function snapshot(items: AgentJournalRenderItem[], fence = 5): AgentSessionSubscribeEvent {
  return {
    type: 'snapshot',
    sessionId: 's',
    fence,
    page: { items, removedItemIds: [] }
  } as unknown as AgentSessionSubscribeEvent
}

function batch(
  items: AgentJournalRenderItem[],
  removedItemIds: string[] = [],
  fence?: number
): AgentSessionSubscribeEvent {
  return {
    type: 'batch',
    sessionId: 's',
    ...(fence !== undefined ? { fence } : {}),
    batch: { items, removedItemIds, submissions: [] }
  } as unknown as AgentSessionSubscribeEvent
}

function run(...events: AgentSessionSubscribeEvent[]): PodTranscriptState {
  return events.reduce(reducePodTranscript, emptyPodTranscriptState('s'))
}

describe('reducePodTranscript', () => {
  it('shows user and assistant text in journal order and keeps the fence for writes', () => {
    const view = podTranscriptView(
      run(snapshot([item('b', 2, say('assistant', 'hello')), item('a', 1, say('user', 'hi'))], 9))
    )
    expect(view.fence).toBe(9)
    expect(view.messages.map((message) => message.kind === 'text' && message.text)).toEqual([
      'hi',
      'hello'
    ])
  })

  it('uses explicit turn scope across omitted prompts and an image after the in-flight words', () => {
    const previous = item('old', 3, say('assistant', 'previous words'))
    const live = item('live', 4, {
      kind: 'message',
      role: 'assistant',
      blocks: [
        { type: 'text', text: 'live words' },
        { type: 'image-ref', path: '/demo/img.png' }
      ]
    })
    const another = item('another', 5, say('assistant', 'older turn, late row'))
    const view = podTranscriptView(
      run(
        snapshot([
          item('t0', 1, turn('completed')),
          item('t1', 2, turn('running')),
          { ...previous, turnScope: { kind: 'turn', turnItemId: 't0' } },
          { ...live, turnScope: { kind: 'turn', turnItemId: 't1' } },
          { ...another, turnScope: { kind: 'turn', turnItemId: 't0' } }
        ])
      )
    )
    expect(view.messages).toMatchObject([
      { text: 'previous words', streaming: false },
      { text: 'live words', streaming: true },
      { kind: 'image' },
      { text: 'older turn, late row', streaming: false }
    ])
  })

  it('grows a streamed reply from later revisions and marks it streaming while the turn runs', () => {
    const state = run(
      snapshot([item('u', 1, say('user', 'go')), item('t', 2, turn('running'))]),
      batch([item('r', 3, say('assistant', 'Wor'), 1)]),
      batch([item('r', 3, say('assistant', 'Working on it'), 2)])
    )
    const view = podTranscriptView(state)
    expect(view.replying).toBe(true)
    expect(view.messages.at(-1)).toMatchObject({ text: 'Working on it', streaming: true })
    const done = podTranscriptView(
      reducePodTranscript(state, batch([item('t', 2, turn('completed'), 2)]))
    )
    expect(done.replying).toBe(false)
    expect(done.messages.at(-1)).toMatchObject({ streaming: false })
  })

  it('never rolls a row back to an older revision, and applies removals', () => {
    const state = run(
      snapshot([item('r', 1, say('assistant', 'new'), 4), item('x', 2, say('user', 'gone'))]),
      batch([item('r', 1, say('assistant', 'old'), 3)], ['x'], 6)
    )
    const view = podTranscriptView(state)
    expect(view.fence).toBe(6)
    expect(view.messages).toHaveLength(1)
    expect(view.messages[0]).toMatchObject({ text: 'new' })
  })

  it.each([
    ['four spaces', '    const first = 1;\n    const second = 2;', ''],
    ['tabs', '\tconst first = 1;\n\tconst second = 2;', ''],
    ['blank lines before code', '    const first = 1;\n    const second = 2;', '\n \t\r\n']
  ])('keeps the opening code indent with %s', (_case, code, prefix) => {
    const view = podTranscriptView(
      run(snapshot([item('r', 1, say('assistant', `${prefix}${code} \t\r\n\n`))]))
    )

    expect(view.messages).toMatchObject([{ kind: 'text', role: 'assistant', text: code }])
  })

  it('trims prose and user text and omits empty bubbles around document cards', () => {
    const view = podTranscriptView(
      run(
        snapshot([
          item('u', 1, say('user', '\n    continue \t\n')),
          item('p', 2, say('assistant', '\n  Done. \t\n')),
          item('e', 3, say('assistant', ' \n\t\r\n')),
          item('v', 4, say('assistant', '\n::orca-visual{file="cost.html" title="Cost"}\n \t'))
        ])
      )
    )

    expect(view.messages).toMatchObject([
      { kind: 'text', role: 'user', text: 'continue' },
      { kind: 'text', role: 'assistant', text: 'Done.' },
      { kind: 'visual', file: 'cost.html', title: 'Cost' }
    ])
  })

  it('lifts ::orca-visual lines out of a reply into document cards', () => {
    const view = podTranscriptView(
      run(
        snapshot([
          item(
            'r',
            1,
            say(
              'assistant',
              'Here is the summary.\n::orca-visual{file="cost.html" title="Cost"}\nDone.'
            )
          )
        ])
      )
    )
    expect(view.messages).toEqual([
      expect.objectContaining({ kind: 'text', text: 'Here is the summary.\nDone.' }),
      expect.objectContaining({ kind: 'visual', file: 'cost.html', title: 'Cost' })
    ])
  })

  it('turns a question into an A/B/C card with its recommended option marked', () => {
    const view = podTranscriptView(
      run(
        snapshot([
          item(
            'q',
            1,
            {
              kind: 'question',
              question: 'Next?',
              options: [
                { id: 'a', label: 'Ship it (Recommended)' },
                { id: 'b', label: 'Wait' }
              ],
              resolution: pending
            },
            2
          )
        ])
      )
    )
    expect(view.messages[0]).toMatchObject({
      kind: 'ask',
      itemId: 'q',
      revision: 2,
      state: 'pending',
      questions: [
        {
          id: 'q1',
          question: 'Next?',
          options: [
            { id: 'a', label: 'Ship it', recommended: true },
            { id: 'b', label: 'Wait', recommended: false }
          ]
        }
      ]
    })
  })

  it('reads an answered question and an approval with its allow and deny options', () => {
    const view = podTranscriptView(
      run(
        snapshot([
          item('q', 1, {
            kind: 'question',
            question: 'Next?',
            options: [{ id: 'a', label: 'A' }],
            resolution: { ...pending, state: 'resolved', selectedOptionId: 'a' }
          }),
          item('p', 2, {
            kind: 'approval',
            title: 'Run command',
            toolName: 'Bash',
            detail: 'npm test',
            declineFeedback: true,
            options: [
              { id: 'y', label: 'Allow', intent: 'allow_once' },
              { id: 'n', label: 'Deny', intent: 'reject_once' }
            ],
            resolution: pending
          })
        ])
      )
    )
    expect(view.messages[0]).toMatchObject({
      kind: 'ask',
      state: 'answered',
      answered: { q1: ['a'] }
    })
    expect(view.messages[1]).toMatchObject({
      kind: 'approval',
      title: 'Run command',
      detail: 'npm test',
      detailProse: false,
      declineTakesFeedback: true,
      options: [
        { id: 'y', intent: 'allow', recommended: true },
        { id: 'n', intent: 'deny', recommended: false }
      ]
    })
  })

  it('keeps the words typed as an answer and the words sent with a decline', () => {
    const view = podTranscriptView(
      run(
        snapshot([
          item('q', 1, {
            kind: 'question',
            question: 'Next?',
            options: [{ id: 'a', label: 'A' }],
            freeTextQuestionId: 'q1',
            resolution: {
              ...pending,
              state: 'resolved',
              answers: [{ questionId: 'q1', optionIds: ['a'], other: '  別案で  ' }]
            }
          }),
          item('p', 2, {
            kind: 'approval',
            title: 'Run command',
            detail: 'npm test',
            declineFeedback: true,
            options: [
              { id: 'y', label: 'Allow', intent: 'allow_once' },
              { id: 'n', label: 'Deny', intent: 'reject_once' }
            ],
            resolution: {
              ...pending,
              state: 'resolved',
              selectedOptionId: 'n',
              feedback: '先にテスト'
            }
          }),
          item('plain', 3, {
            kind: 'question',
            question: 'Again?',
            options: [{ id: 'a', label: 'A' }],
            resolution: { ...pending, state: 'resolved', selectedOptionId: 'a' }
          })
        ])
      )
    )
    expect(view.messages[0]).toMatchObject({
      answered: { q1: ['a'] },
      answeredText: { q1: '別案で' }
    })
    expect(view.messages[1]).toMatchObject({ selectedOptionId: 'n', feedback: '先にテスト' })
    // A card answered by choice alone carries no typed words.
    expect('answeredText' in view.messages[2]!).toBe(false)
  })

  it.each(['', '  '])('keeps an allowed blank answer (%j) in the receipt', (other) => {
    const question: AgentJournalItemBody = {
      kind: 'question',
      question: 'Enter a value',
      options: [],
      freeTextQuestionId: 'q1',
      freeTextInput: { allowEmpty: true },
      resolution: pending
    }
    const opened = podTranscriptView(run(snapshot([item('q', 1, question)]))).messages[0]
    expect(opened).toMatchObject({ questions: [{ allowsFreeText: true, allowEmpty: true }] })
    const answered = podTranscriptView(
      run(
        snapshot([
          item('q', 1, {
            ...question,
            resolution: {
              ...pending,
              state: 'resolved',
              answers: [{ questionId: 'q1', optionIds: [], other }]
            }
          })
        ])
      )
    ).messages[0]
    expect(answered).toMatchObject({ state: 'answered', answeredText: { q1: other } })
    if (answered?.kind === 'ask') {
      expect(podSettledSummary(answered).lines).toEqual([[{ text: '空の回答', markdown: false }]])
    }
  })

  it('preserves raw Codex command and MCP details, and keeps descriptions and plans as prose', () => {
    const command = 'printf "%s" "**literal** `value`"'
    const json = '{"query":"**literal** `value`"}'
    const plan = '## Plan\n\n1. **Step**'
    const description = 'Runs the **tests**'
    const approval = (id: string, sequence: number, extra: Partial<AgentJournalApprovalItem>) =>
      item(id, sequence, {
        kind: 'approval',
        title: 'Review',
        detail: null,
        options: [{ id: 'y', label: 'Allow', intent: 'allow_once' }],
        resolution: pending,
        ...extra
      })
    const view = podTranscriptView(
      run(
        snapshot([
          approval('plan', 1, { subject: { kind: 'plan', text: plan } }),
          approval('command', 2, { detail: command }),
          approval('mcp', 3, { detail: json }),
          approval('described', 4, { description, detail: command })
        ])
      )
    )
    expect(view.messages).toMatchObject([
      { kind: 'approval', detail: plan, detailProse: true },
      { kind: 'approval', toolName: null, detail: command, detailProse: false },
      { kind: 'approval', toolName: null, detail: json, detailProse: false },
      { kind: 'approval', description, detail: command, detailProse: false }
    ])
  })

  it('hides subagent rows and marks the stream ended', () => {
    const state = run(
      snapshot([{ ...item('s', 1, say('assistant', 'inner')), agentId: 'sub-1' }]),
      { type: 'end' }
    )
    const view = podTranscriptView(state)
    expect(view.messages).toHaveLength(0)
    expect(view.ended).toBe(true)
  })

  it('tells each reply row its turn and how that turn ended, from words the chat hides', () => {
    const inTurn = (turnItemId: string): AgentJournalRenderItem['turnScope'] => ({
      kind: 'turn',
      turnItemId
    })
    const scoped = (itemId: string, sequence: number, text: string, turnItemId: string) => ({
      ...item(itemId, sequence, say('assistant', text)),
      turnScope: inTurn(turnItemId)
    })
    const turnItem = (itemId: string, sequence: number, state: 'running' | 'completed') =>
      item(itemId, sequence, { kind: 'turn', turnId: itemId, state })
    const view = podTranscriptView(
      run(
        snapshot([
          turnItem('ta', 1, 'completed'),
          scoped('a1', 2, '見ています。', 'ta'),
          scoped('a2', 3, '終わりました。', 'ta'),
          turnItem('tq', 4, 'completed'),
          scoped('q1', 5, '調べています。', 'tq'),
          scoped('q2', 6, 'NO_REPLY', 'tq'),
          { ...item('n1', 7, say('assistant', '共有の行です。')), turnScope: { kind: 'thread' } },
          turnItem('tr', 8, 'running'),
          scoped('r1', 9, '確かめています。', 'tr'),
          scoped('r2', 10, '結果は', 'tr')
        ])
      )
    )
    const answered = { id: 'ta', end: 'answered', answerId: 'a2:0' }
    const quiet = { id: 'tq', end: 'quiet', answerId: null }
    const running = { id: 'tr', end: 'running', answerId: null }
    expect(view.messages.map((message) => message.id)).toEqual([
      'a1:0',
      'a2:0',
      'q1:0',
      'n1:0',
      'r1:0',
      'r2:0'
    ])
    expect(Object.fromEntries(view.replyTurns ?? [])).toEqual({
      'a1:0': answered,
      'a2:0': answered,
      'q1:0': quiet,
      'r1:0': running,
      'r2:0': running
    })
  })

  it('tells a turn that ended short of an answer from one that answered, by its lifecycle', () => {
    type Lifecycle = Omit<Extract<AgentJournalItemBody, { kind: 'turn' }>, 'kind' | 'turnId'>
    const turnItem = (itemId: string, sequence: number, lifecycle: Lifecycle) =>
      item(itemId, sequence, { kind: 'turn', turnId: itemId, ...lifecycle })
    const scoped = (itemId: string, sequence: number, turnItemId: string) => {
      const turnScope: AgentJournalRenderItem['turnScope'] = { kind: 'turn', turnItemId }
      return { ...item(itemId, sequence, say('assistant', '調べています。')), turnScope }
    }
    const ends: [string, Lifecycle][] = [
      ['interrupted', { state: 'interrupted' }],
      ['unverifiable', { state: 'unverifiable' }],
      ['cancelled', { state: 'completed', outcome: 'cancellation', steered: true }],
      ['failed', { state: 'completed', outcome: 'failure' }],
      ['superseded', { state: 'completed', outcome: 'superseded' }],
      // A turn still `running` with a newer one after it never finished.
      ['left running', { state: 'running' }],
      ['succeeded', { state: 'completed', outcome: 'success' }],
      ['completed', { state: 'completed' }]
    ]
    const view = podTranscriptView(
      run(
        snapshot([
          ...ends.flatMap(([id, lifecycle], index) => [
            turnItem(id, index * 2 + 1, lifecycle),
            scoped(`${id}-row`, index * 2 + 2, id)
          ]),
          turnItem('last', 100, { state: 'completed' })
        ])
      )
    )
    expect(view.replying).toBe(false)
    expect(
      Object.fromEntries([...(view.replyTurns ?? [])].map(([row, turn]) => [row, turn.end]))
    ).toEqual({
      'interrupted-row:0': 'stopped',
      'unverifiable-row:0': 'stopped',
      'cancelled-row:0': 'stopped',
      'failed-row:0': 'stopped',
      'superseded-row:0': 'stopped',
      'left running-row:0': 'stopped',
      'succeeded-row:0': 'answered',
      'completed-row:0': 'answered'
    })
    expect(view.replyTurns?.get('failed-row:0')?.answerId).toBeNull()
    expect(view.replyTurns?.get('succeeded-row:0')?.answerId).toBe('succeeded-row:0')
  })

  it('judges rows whose turn record is off the page by the host’s newest turn, kept across updates', () => {
    const progress = (itemId: string, sequence: number, scoped = true): AgentJournalRenderItem => ({
      ...item(itemId, sequence, say('assistant', '調べています。')),
      ...(scoped ? { turnScope: { kind: 'turn', turnItemId: 'tx' } } : {})
    })
    const newest = (
      lifecycle: Pick<AgentJournalTurnLifecycle, 'state' | 'outcome'>
    ): AgentSessionLatestTurn => ({
      itemId: 'tx',
      observedAt: 1001,
      turn: { turnId: 'tx', ...lifecycle }
    })
    const told = (
      event: AgentSessionSubscribeEvent,
      latestTurn: AgentSessionLatestTurn
    ): AgentSessionSubscribeEvent =>
      event.type === 'snapshot'
        ? { ...event, page: { ...event.page, latestTurn } }
        : event.type === 'batch'
          ? { ...event, latestTurn }
          : event
    const ends = (state: PodTranscriptState) =>
      Object.fromEntries(
        [...(podTranscriptView(state).replyTurns ?? [])].map(([row, turn]) => [row, turn.end])
      )
    const running = newest({ state: 'running' })
    // The record of turn `tx` is not on the page; a row that names no turn falls in it.
    const reread = run(told(snapshot([progress('r0', 50, false), progress('r1', 51)]), running))
    expect(reread.latestTurn).toEqual(running)
    expect(ends(reread)).toEqual({ 'r0:0': 'running', 'r1:0': 'running' })
    const grown = reducePodTranscript(reread, told(batch([progress('r2', 52)]), running))
    expect(ends(grown)).toEqual({ 'r0:0': 'running', 'r1:0': 'running', 'r2:0': 'running' })
    // A batch with no rows restates nothing, so the host's word stands.
    expect(reducePodTranscript(grown, batch([])).latestTurn).toEqual(running)
    const tool = item('s1', 53, { kind: 'status', text: 'ツールを実行しました。' })
    const stops: Pick<AgentJournalTurnLifecycle, 'state' | 'outcome'>[] = [
      { state: 'interrupted' },
      { state: 'unverifiable' },
      { state: 'completed', outcome: 'failure' },
      { state: 'completed', outcome: 'cancellation' },
      { state: 'completed', outcome: 'superseded' }
    ]
    for (const lifecycle of stops) {
      const stopped = reducePodTranscript(grown, told(batch([tool]), newest(lifecycle)))
      expect(ends(stopped)).toEqual({ 'r0:0': 'stopped', 'r1:0': 'stopped', 'r2:0': 'stopped' })
    }
    const answered = reducePodTranscript(
      grown,
      told(batch([tool]), newest({ state: 'completed', outcome: 'success' }))
    )
    expect(ends(answered)).toEqual({ 'r0:0': 'answered', 'r1:0': 'answered', 'r2:0': 'answered' })
    expect(podTranscriptView(answered).replyTurns?.get('r0:0')?.answerId).toBe('r2:0')
  })

  it('keeps what the chat saw of its turns across re-reads and resets, for the rows still loaded', () => {
    const latest = (
      itemId: string,
      lifecycle: Pick<AgentJournalTurnLifecycle, 'state' | 'outcome'>
    ): AgentSessionLatestTurn => ({
      itemId,
      observedAt: 1000,
      turn: { turnId: itemId, ...lifecycle }
    })
    const reread = (
      items: AgentJournalRenderItem[],
      latestTurn: AgentSessionLatestTurn,
      kind: 'snapshot' | 'reset'
    ): AgentSessionSubscribeEvent => {
      const event = snapshot(items)
      if (event.type !== 'snapshot') {
        throw new Error('not a snapshot')
      }
      const page = { ...event.page, latestTurn }
      return kind === 'snapshot'
        ? { ...event, page }
        : { type: 'reset', sessionId: 's', reset: 'journal_gap', fence: 5, page }
    }
    const reply = (itemId: string, sequence: number, text: string, turnItemId?: string) => ({
      ...item(itemId, sequence, say('assistant', text)),
      turnScope: turnItemId ? { kind: 'turn' as const, turnItemId } : { kind: 'unknown' as const }
    })
    const seen = (state: PodTranscriptState) => ({
      rows: Object.fromEntries(state.turnsSeen.rows),
      ends: Object.fromEntries([...state.turnsSeen.ends].map(([id, end]) => [id, end.state]))
    })
    const shown = (state: PodTranscriptState) =>
      Object.fromEntries(
        [...(podTranscriptView(state).replyTurns ?? [])].map(([row, turn]) => [
          row,
          turn.guessed ? `${turn.end}?` : turn.end
        ])
      )
    const progress = [reply('p1', 10, '調べています。'), reply('p2', 11, 'まだです。', 't1')]
    const nextTurn = [
      item('u2', 12, say('user', '明日は？')),
      { ...item('t2', 13, { kind: 'turn', turnId: 't2', state: 'completed', outcome: 'success' }) },
      reply('a2', 14, '晴れです。', 't2')
    ]
    for (const kind of ['snapshot', 'reset'] as const) {
      // Turn t1's record is off the page; the host names it running.
      const running = run(reread(progress, latest('t1', { state: 'running' }), kind))
      expect(seen(running)).toEqual({ rows: { p1: 't1' }, ends: { t1: 'running' } })
      // Re-read after the next turn: t1 is neither on the page nor the host's newest any more.
      const after = reducePodTranscript(
        running,
        reread(
          [...progress, ...nextTurn],
          latest('t2', { state: 'completed', outcome: 'success' }),
          kind
        )
      )
      expect(seen(after)).toEqual({ rows: { p1: 't1' }, ends: { t1: 'running', t2: 'completed' } })
      expect(shown(after)).toEqual({ 'p1:0': 'stopped', 'p2:0': 'stopped', 'a2:0': 'answered' })
      // Rows that leave the page take their turns with them.
      const gone = reducePodTranscript(after, batch([], ['p1', 'p2']))
      expect(seen(gone)).toEqual({ rows: {}, ends: { t2: 'completed' } })
      // The same chat opening its stream again keeps what it saw; another chat starts over.
      expect(emptyPodTranscriptState('s', after).turnsSeen).toBe(after.turnsSeen)
      expect(seen(emptyPodTranscriptState('other', after))).toEqual({ rows: {}, ends: {} })
      // A chat that never saw t1 judges its rows by themselves.
      const opened = run(
        reread(
          [...progress, ...nextTurn],
          latest('t2', { state: 'completed', outcome: 'success' }),
          kind
        )
      )
      expect(shown(opened)).toEqual({ 'p2:0': 'answered?', 'a2:0': 'answered' })
    }
  })
})

it('decodes legacy history and favors current attachment-only answers over the legacy field', () => {
  const single = {
    kind: 'question' as const,
    question: 'Which?',
    options: [],
    freeTextQuestionId: 'q1',
    resolution: { ...pending, state: 'resolved' as const, selectedOptionId: 'q1:try%20again' }
  }
  const group = {
    ...single,
    questions: [
      { id: 'q1', question: 'Which?', options: [{ id: 'a', label: 'A' }], multiSelect: false },
      { id: 'q2', question: 'Why?', options: [], multiSelect: false, freeTextQuestionId: 'q2' }
    ],
    resolution: {
      ...single.resolution,
      selectedOptionId:
        'question-group:%5B%7B%22questionId%22%3A%22q1%22%2C%22optionIds%22%3A%5B%22a%22%5D%7D%2C%7B%22questionId%22%3A%22q2%22%2C%22optionIds%22%3A%5B%5D%2C%22other%22%3A%22test%22%7D%5D'
    }
  }
  const modern = {
    ...single,
    resolution: {
      ...single.resolution,
      answers: [{ questionId: 'q1', optionIds: [], attachments: ['/tmp/answer.png'] }]
    }
  }
  const { messages } = podTranscriptView(
    run(
      snapshot([
        item('old-single', 1, single),
        item('old-group', 2, group),
        item('modern', 3, modern)
      ])
    )
  )
  expect(messages).toMatchObject([
    { kind: 'ask', answeredText: { q1: 'try again' } },
    { kind: 'ask', answered: { q1: ['a'] }, answeredText: { q2: 'test' } },
    { kind: 'ask', answered: { q1: [] }, answeredAttachments: { q1: ['/tmp/answer.png'] } }
  ])
  const attached = messages[2]
  expect(attached?.kind === 'ask' && podSettledSummary(attached).lines).toEqual([
    [{ text: '添付: answer.png', markdown: false }]
  ])
})

it('reuses unchanged history but rechecks the streaming tail and same-revision replacements', () => {
  const initial = run(
    snapshot([
      item('photo', 1, {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'image-ref', path: '/demo/photo.png' }]
      }),
      item('t1', 2, turn('running')),
      item('reply', 3, say('assistant', 'first'))
    ])
  )
  const before = podTranscriptView(initial)
  expect(before.messages[1]).toMatchObject({ text: 'first', streaming: true })
  const done = reducePodTranscript(initial, batch([item('t1', 2, turn('completed'), 2)]))
  const after = podTranscriptView(done)
  expect(after.messages[0]).toBe(before.messages[0])
  expect(after.messages[1]).toMatchObject({ text: 'first', streaming: false })
  const edited = reducePodTranscript(done, batch([item('reply', 3, say('assistant', 'corrected'))]))
  expect(podTranscriptView(edited).messages[1]).toMatchObject({
    text: 'corrected',
    streaming: false
  })
  expect(podTranscriptView(initial).messages[1]).toMatchObject({ text: 'first', streaming: true })
})
