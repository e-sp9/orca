import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  POD_GROUPS_EMPTY,
  POD_GROUP_MAX,
  POD_GROUP_NAME_MAX,
  POD_GROUP_OTHER,
  POD_GROUP_PRESETS,
  applyPodGroupOp,
  podGroupInputName,
  podGroupName,
  podGroupNameProblem,
  podGroupNameProblemText,
  podGroupOf,
  podGroupPresetsLeft,
  podNewGroupId,
  type PodBotGroups,
  type PodGroupOp
} from './pod-bot-groups'

const run = (ops: PodGroupOp[], from: PodBotGroups = POD_GROUPS_EMPTY) =>
  ops.reduce(applyPodGroupOp, from)
const names = (state: PodBotGroups) => state.groups.map((group) => group.name)

const two = run([
  { kind: 'create', id: 'work', name: '仕事' },
  { kind: 'create', id: 'dev', name: '個人開発' }
])

describe('group names', () => {
  it('are kept as one line with single spaces and a length cap', () => {
    expect(podGroupName('  お金 \n  経理  ')).toBe('お金 経理')
    expect([...podGroupName('あ'.repeat(POD_GROUP_NAME_MAX + 5))]).toHaveLength(POD_GROUP_NAME_MAX)
  })

  it('refuse an empty name, a name already taken (whatever its width or case) and a group past the cap', () => {
    expect(podGroupNameProblem(two, '   ')).toBe('empty')
    expect(podGroupNameProblem(two, ' 仕事 ')).toBe('duplicate')
    expect(podGroupNameProblem(run([{ kind: 'create', id: 'a', name: 'Dev' }]), 'ｄｅｖ')).toBe(
      'duplicate'
    )
    expect(podGroupNameProblem(two, '仕事', 'work')).toBeNull()
    expect(podGroupNameProblem(two, '個人開発', 'work')).toBe('duplicate')
    const full = run(
      Array.from({ length: POD_GROUP_MAX }, (_, index): PodGroupOp => {
        return { kind: 'create', id: `g${index}`, name: `G${index}` }
      })
    )
    expect(full.groups).toHaveLength(POD_GROUP_MAX)
    expect(podGroupNameProblem(full, 'one more')).toBe('full')
    expect(podGroupNameProblem(full, 'renamed', 'g0')).toBeNull()
    for (const problem of ['empty', 'duplicate', 'full'] as const) {
      expect(podGroupNameProblemText(problem).length).toBeGreaterThan(0)
    }
  })

  it('offers the presets that are not made yet', () => {
    expect(podGroupPresetsLeft(POD_GROUPS_EMPTY)).toEqual([...POD_GROUP_PRESETS])
    expect(podGroupPresetsLeft(two)).toEqual(['メイン', 'お金・経理', '発信・メモ'])
  })

  it('makes ids that differ and are never the "no group" section', () => {
    const ids = new Set(Array.from({ length: 50 }, () => podNewGroupId(1)))
    expect(ids.size).toBe(50)
    expect(ids.has(POD_GROUP_OTHER)).toBe(false)
  })
})

describe('applyPodGroupOp', () => {
  it('creates groups in order and can put a bot in the new one at once', () => {
    expect(names(two)).toEqual(['仕事', '個人開発'])
    const made = applyPodGroupOp(two, { kind: 'create', id: 'memo', name: ' メモ ', botId: 'bot' })
    expect(names(made)).toEqual(['仕事', '個人開発', 'メモ'])
    expect(podGroupOf(made, 'bot')).toEqual({ id: 'memo', name: 'メモ' })
  })

  it('changes nothing for a taken name, a taken id or the reserved id', () => {
    expect(applyPodGroupOp(two, { kind: 'create', id: 'x', name: '仕事' })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'create', id: 'work', name: '別名' })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'create', id: POD_GROUP_OTHER, name: '別名' })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'create', id: '', name: '別名' })).toBe(two)
  })

  it('renames, and refuses a name another group has', () => {
    expect(names(applyPodGroupOp(two, { kind: 'rename', groupId: 'work', name: '本業' }))).toEqual([
      '本業',
      '個人開発'
    ])
    expect(applyPodGroupOp(two, { kind: 'rename', groupId: 'work', name: '個人開発' })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'rename', groupId: 'work', name: ' ' })).toBe(two)
  })

  it('moves a group up or down and stops at the ends', () => {
    expect(names(applyPodGroupOp(two, { kind: 'move', groupId: 'dev', delta: -1 }))).toEqual([
      '個人開発',
      '仕事'
    ])
    expect(applyPodGroupOp(two, { kind: 'move', groupId: 'dev', delta: 1 })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'move', groupId: 'work', delta: -1 })).toBe(two)
    expect(applyPodGroupOp(two, { kind: 'move', groupId: 'gone', delta: 1 })).toBe(two)
  })

  it('puts a dragged group at its new place, the ones between sliding over', () => {
    const four = run(
      [
        { kind: 'create', id: 'money', name: 'お金・経理' },
        { kind: 'create', id: 'notes', name: '発信・メモ' }
      ],
      two
    )
    const place = (groupId: string, index: number) =>
      names(applyPodGroupOp(four, { kind: 'place', groupId, index }))
    expect(place('work', 2)).toEqual(['個人開発', 'お金・経理', '仕事', '発信・メモ'])
    expect(place('notes', 0)).toEqual(['発信・メモ', '仕事', '個人開発', 'お金・経理'])
    expect(place('dev', 99)).toEqual(['仕事', 'お金・経理', '発信・メモ', '個人開発'])
    expect(applyPodGroupOp(four, { kind: 'place', groupId: 'dev', index: 1 })).toBe(four)
    expect(applyPodGroupOp(four, { kind: 'place', groupId: 'gone', index: 0 })).toBe(four)
    expect(applyPodGroupOp(four, { kind: 'place', groupId: 'dev', index: Number.NaN })).toBe(four)
  })

  it('keeps a bot in one group at most', () => {
    const state = run(
      [
        { kind: 'assign', botId: 'a', groupId: 'work' },
        { kind: 'assign', botId: 'b', groupId: 'work' },
        { kind: 'assign', botId: 'a', groupId: 'dev' }
      ],
      two
    )
    expect(podGroupOf(state, 'a')?.id).toBe('dev')
    expect(podGroupOf(state, 'b')?.id).toBe('work')
    expect(
      podGroupOf(applyPodGroupOp(state, { kind: 'assign', botId: 'a', groupId: null }), 'a')
    ).toBeNull()
    // A group that is not there takes no bot.
    expect(applyPodGroupOp(state, { kind: 'assign', botId: 'b', groupId: 'gone' })).toBe(state)
    expect(podGroupOf(state, 'never-assigned')).toBeNull()
  })

  it('deleting a group puts its bots back in no group and leaves the others alone', () => {
    const state = run(
      [
        { kind: 'assign', botId: 'a', groupId: 'work' },
        { kind: 'assign', botId: 'b', groupId: 'dev' },
        { kind: 'collapse', sectionId: 'work', collapsed: true },
        { kind: 'collapse', sectionId: POD_GROUP_OTHER, collapsed: true },
        { kind: 'remove', groupId: 'work' }
      ],
      two
    )
    expect(names(state)).toEqual(['個人開発'])
    expect(podGroupOf(state, 'a')).toBeNull()
    expect(podGroupOf(state, 'b')?.id).toBe('dev')
    expect(state.collapsed).toEqual([POD_GROUP_OTHER])
    expect(applyPodGroupOp(state, { kind: 'remove', groupId: 'work' })).toBe(state)
  })

  it('folds and unfolds a section once, and only one that exists', () => {
    const folded = applyPodGroupOp(two, { kind: 'collapse', sectionId: 'dev', collapsed: true })
    expect(folded.collapsed).toEqual(['dev'])
    expect(applyPodGroupOp(folded, { kind: 'collapse', sectionId: 'dev', collapsed: true })).toBe(
      folded
    )
    expect(
      applyPodGroupOp(folded, { kind: 'collapse', sectionId: 'dev', collapsed: false }).collapsed
    ).toEqual([])
    expect(applyPodGroupOp(two, { kind: 'collapse', sectionId: 'gone', collapsed: true })).toBe(two)
  })

  it('replays on top of saved groups: an assignment to a group made in the same run lands', () => {
    const saved = run([
      { kind: 'create', id: 'old', name: '前からある' },
      { kind: 'assign', botId: 'kept', groupId: 'old' }
    ])
    const merged = run(
      [
        { kind: 'create', id: 'new', name: '新しい', botId: 'a' },
        { kind: 'assign', botId: 'b', groupId: 'new' }
      ],
      saved
    )
    expect(names(merged)).toEqual(['前からある', '新しい'])
    expect(podGroupOf(merged, 'kept')?.id).toBe('old')
    expect(podGroupOf(merged, 'a')?.id).toBe('new')
    expect(podGroupOf(merged, 'b')?.id).toBe('new')
  })
})

it('keeps twenty whole emoji in both the group input and saved name', () => {
  const emoji = '👩🏽‍💻'
  const long = emoji.repeat(21)
  const expected = emoji.repeat(20)
  expect(podGroupInputName(long)).toBe(expected)
  const created = applyPodGroupOp(POD_GROUPS_EMPTY, { kind: 'create', id: 'emoji', name: long })
  expect(created.groups[0]?.name).toBe(expected)
  const renamed = applyPodGroupOp(created, {
    kind: 'rename',
    groupId: 'emoji',
    name: '😀'.repeat(21)
  })
  expect(renamed.groups[0]?.name).toBe('😀'.repeat(20))
})

describe('group names where Intl.Segmenter is missing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('counts code points instead, so a surrogate pair is never cut in half', async () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined })
    vi.resetModules()
    const fallback = await import('./pod-bot-groups')
    const emoji = '😀'.repeat(POD_GROUP_NAME_MAX + 3)
    const kept = fallback.podGroupInputName(emoji)
    expect(Array.from(kept)).toHaveLength(POD_GROUP_NAME_MAX)
    expect(kept).toBe('😀'.repeat(POD_GROUP_NAME_MAX))
    expect(fallback.podGroupName(`  ${'あ'.repeat(POD_GROUP_NAME_MAX + 5)}  `)).toBe(
      'あ'.repeat(POD_GROUP_NAME_MAX)
    )
    // A joined emoji is several code points: this path counts each of them.
    expect(Array.from(fallback.podGroupInputName('👨‍👩‍👧'.repeat(10)))).toHaveLength(POD_GROUP_NAME_MAX)
  })
})
