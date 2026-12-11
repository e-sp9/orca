import { describe, expect, it } from 'vitest'
import { podPinnedBots } from './pod-bot-list'
import { POD_GROUPS_EMPTY, POD_GROUP_OTHER, type PodBotGroups } from './pod-bot-groups'
import type { PodBot } from './pod-chat-model'
import {
  podGroupPills,
  podPillRevealOffset,
  podGroupSections,
  podStagePin,
  podListStaged,
  podTalkListView
} from './pod-group-view'

function bot(id: string, lastActiveAt: number, extra: Partial<PodBot> = {}): PodBot {
  return {
    id,
    name: id,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt,
    avatarColor: null,
    workspaceId: null,
    createdAt: null,
    ...extra
  }
}

// Newest first: ops, planner, release, design, notes, writer.
const bots = [
  bot('release', 40, { needsYou: 2 }),
  bot('design', 30),
  bot('ops', 60, { working: true }),
  bot('planner', 50, { needsYou: 1 }),
  bot('notes', 20),
  bot('writer', 10)
]
const groups: PodBotGroups = {
  groups: [
    { id: 'work', name: '仕事' },
    { id: 'dev', name: '個人開発' },
    { id: 'memo', name: 'メモ' }
  ],
  memberOf: new Map([
    ['release', 'work'],
    ['ops', 'work'],
    ['planner', 'work'],
    ['design', 'dev'],
    ['left-the-host', 'dev']
  ]),
  collapsed: []
}
const ids = (list: readonly PodBot[]) => list.map((each) => each.id)

function view(input: {
  pins?: string[]
  groups?: PodBotGroups
  groupId?: string | null
  filter?: 'all' | 'needs-you' | 'working'
  query?: string
  searchOpen?: boolean
}) {
  return podTalkListView({
    bots,
    pinned: podPinnedBots(bots, input.pins ?? []),
    groups: input.groups ?? POD_GROUPS_EMPTY,
    groupId: input.groupId ?? null,
    filter: input.filter ?? 'all',
    query: input.query ?? '',
    searchOpen: input.searchOpen ?? false
  })
}
const listed = (result: ReturnType<typeof view>) =>
  result.sections.flatMap((section) => ids(section.bots))

describe('the pinned stage and the list under it', () => {
  it('with no pins there is no stage: every bot is in the list, none promoted', () => {
    const result = view({})
    expect(result.stage).toEqual([])
    expect(listed(result)).toEqual(['ops', 'planner', 'release', 'design', 'notes', 'writer'])
    expect(result.sections).toHaveLength(1)
    expect(result.sections[0]?.name).toBeNull()
  })

  it('puts exactly the pinned bots on the stage, in pin order, and the rest in the list', () => {
    for (const pins of [['design'], ['writer', 'release'], ['notes', 'ops', 'design', 'release']]) {
      const result = view({ pins })
      expect(ids(result.stage)).toEqual(pins)
      const below = listed(result)
      expect(below.filter((id) => pins.includes(id))).toEqual([])
      expect([...pins, ...below].sort()).toEqual(ids(bots).sort())
      expect(result.listed).toBe(bots.length - pins.length)
    }
  })

  it('shows every pinned bot and an empty list when all are pinned', () => {
    const result = view({ pins: ids(bots) })
    expect(result.stage).toHaveLength(bots.length)
    expect(result.listed).toBe(0)
  })

  it('has no stage under 要確認, 実行中 or a search: those list every match, pinned too', () => {
    const needs = view({ pins: ['release'], filter: 'needs-you' })
    expect(needs.stage).toEqual([])
    expect(listed(needs)).toEqual(['release', 'planner'])
    expect(listed(view({ pins: ['ops'], filter: 'working' }))).toEqual(['ops'])
    const search = view({ pins: ['release'], query: 'rel', searchOpen: true })
    expect(search.stage).toEqual([])
    expect(listed(search)).toEqual(['release'])
  })
})

describe('podGroupPills', () => {
  it('counts every bot of a group, pinned or not, and marks what waits or works inside', () => {
    expect(podGroupPills(bots, groups)).toEqual([
      { id: 'work', name: '仕事', count: 3, mark: 'needs-you' },
      { id: 'dev', name: '個人開発', count: 1, mark: null },
      { id: 'memo', name: 'メモ', count: 0, mark: null }
    ])
    const quiet = bots.map((each) => ({ ...each, needsYou: 0 }))
    expect(podGroupPills(quiet, groups)[0]?.mark).toBe('working')
    expect(podGroupPills(bots, POD_GROUPS_EMPTY)).toEqual([])
  })
})

describe('sections of the list', () => {
  it('is one plain list while the person has no groups', () => {
    expect(podGroupSections(bots, POD_GROUPS_EMPTY)).toEqual([
      { id: 'all', name: null, bots, collapsed: false, mark: null }
    ])
  })

  it('lists each group that has an unpinned bot, in the person’s order, then その他', () => {
    const result = view({ pins: ['design'], groups })
    expect(result.sections.map((section) => [section.id, section.name, ids(section.bots)])).toEqual(
      [
        ['work', '仕事', ['ops', 'planner', 'release']],
        [POD_GROUP_OTHER, 'その他', ['notes', 'writer']]
      ]
    )
    // 個人開発's only bot is pinned and メモ is empty: neither gets an empty heading.
    expect(ids(result.stage)).toEqual(['design'])
  })

  it('leaves その他 out when every unpinned bot is in a group', () => {
    const result = view({ pins: ['notes', 'writer'], groups })
    expect(result.sections.map((section) => section.id)).toEqual(['work', 'dev'])
  })

  it('retains the folded その他 heading when all grouped bots are pinned', () => {
    const result = view({
      pins: ['release', 'ops', 'planner', 'design'],
      groups: { ...groups, collapsed: [POD_GROUP_OTHER] }
    })
    expect(result.sections.map(({ name, collapsed }) => [name, collapsed])).toEqual([
      ['その他', true]
    ])
    expect(listed(result)).toEqual(['notes', 'writer'])
  })

  it('a folded section keeps its bots counted and says what waits or works inside', () => {
    const folded = { ...groups, collapsed: ['work', POD_GROUP_OTHER] }
    const result = view({ groups: folded })
    expect(result.sections.map((s) => [s.id, s.collapsed, s.mark, s.bots.length])).toEqual([
      ['work', true, 'needs-you', 3],
      ['dev', false, null, 1],
      [POD_GROUP_OTHER, true, null, 2]
    ])
    expect(result.listed).toBe(6)
  })

  it('has no headings under 要確認 or a search', () => {
    expect(view({ groups, filter: 'needs-you' }).sections.map((s) => s.name)).toEqual([null])
    expect(view({ groups, query: 'o', searchOpen: true }).sections.map((s) => s.name)).toEqual([
      null
    ])
  })
})

describe('a picked group', () => {
  it('narrows the stage and the list to the group: its pinned bots stay on the stage', () => {
    const result = view({ pins: ['design', 'release'], groups, groupId: 'work' })
    expect(result.groupId).toBe('work')
    expect(ids(result.stage)).toEqual(['release'])
    expect(listed(result)).toEqual(['ops', 'planner'])
    expect(result.sections.map((section) => section.name)).toEqual([null])
    expect(result.emptyGroup).toBe(false)
  })

  it('shows a group whose bots are all pinned on the stage alone, not as empty', () => {
    const result = view({ pins: ['design'], groups, groupId: 'dev' })
    expect(ids(result.stage)).toEqual(['design'])
    expect(result.listed).toBe(0)
    expect(result.emptyGroup).toBe(false)
  })

  it('says a group with no bot is empty (a bot that left the host does not count)', () => {
    expect(view({ groups, groupId: 'memo' }).emptyGroup).toBe(true)
    const onlyGone = { ...groups, memberOf: new Map([['left-the-host', 'dev']]) }
    expect(view({ groups: onlyGone, groupId: 'dev' }).emptyGroup).toBe(true)
  })

  it('narrows 要確認 to the group too', () => {
    const result = view({ groups, groupId: 'work', filter: 'needs-you' })
    expect(listed(result)).toEqual(['release', 'planner'])
    const dev = view({ groups, groupId: 'dev', filter: 'needs-you' })
    expect(listed(dev)).toEqual([])
    expect(dev.needsTotal).toBe(0)
    expect(view({ groups, filter: 'needs-you' }).needsTotal).toBe(3)
  })

  it('falls back to すべて when the picked group is gone, and on the search screen', () => {
    const gone = view({ pins: ['release'], groups, groupId: 'deleted' })
    expect(gone.groupId).toBeNull()
    expect(ids(gone.stage)).toEqual(['release'])
    const search = view({ groups, groupId: 'work', searchOpen: true })
    expect(search.groupId).toBeNull()
    expect(listed(search)).toHaveLength(bots.length)
  })
})

describe('a pin’s place on the stage', () => {
  const stage = [{ id: 'release' }, { id: 'ops' }]

  it('is counted where the stage is on screen', () => {
    const staged = podListStaged({ filter: 'all', query: '', searchOpen: false })
    expect(staged).toBe(true)
    expect(podStagePin(stage, 'ops', staged)).toEqual({ index: 1, count: 2 })
    expect(podStagePin(stage, 'design', staged)).toBeNull()
  })

  it.each([
    { filter: 'needs-you' as const, query: '', searchOpen: false },
    { filter: 'working' as const, query: '', searchOpen: false },
    { filter: 'all' as const, query: '', searchOpen: true },
    { filter: 'all' as const, query: 'rel', searchOpen: false }
  ])('is not offered with no stage on screen (%j)', (shown) => {
    expect(podListStaged(shown)).toBe(false)
    expect(podStagePin(stage, 'ops', podListStaged(shown))).toBeNull()
    expect(view({ pins: ['release', 'ops'], ...shown }).stage).toEqual([])
  })
})

it('reveals a selected pill from either edge using its measured viewport', () => {
  const viewport = { x: 30, width: 300 }
  expect(podPillRevealOffset({ x: 360, width: 78 }, viewport, 120, 400)).toBe(228)
  expect(podPillRevealOffset({ x: 10, width: 70 }, viewport, 120, 400)).toBe(100)
  expect(podPillRevealOffset({ x: 90, width: 80 }, viewport, 120, 400)).toBe(120)
})
