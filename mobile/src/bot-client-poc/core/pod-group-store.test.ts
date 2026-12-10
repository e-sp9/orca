import { describe, expect, it } from 'vitest'
import {
  POD_GROUP_MAX,
  POD_GROUP_OTHER,
  applyPodGroupOp,
  type PodBotGroups
} from './pod-bot-groups'
import {
  POD_GROUPS_DEMO_STORAGE_KEY,
  POD_GROUPS_STORAGE_KEY,
  createPodGroupStore,
  parsePodBotGroups,
  podHostGroupsKey,
  serializePodBotGroups
} from './pod-group-store'

const state: PodBotGroups = {
  groups: [
    { id: 'work', name: '仕事' },
    { id: 'dev', name: '個人開発' }
  ],
  memberOf: new Map([
    ['a', 'work'],
    ['gone-bot', 'dev']
  ]),
  collapsed: ['dev', POD_GROUP_OTHER]
}

describe('parsePodBotGroups', () => {
  it('reads nothing usable as "no groups saved"', () => {
    expect(parsePodBotGroups(null)).toBeNull()
    expect(parsePodBotGroups('not json')).toBeNull()
    expect(parsePodBotGroups('[]')).toBeNull()
    expect(parsePodBotGroups('{"groups":"work"}')).toBeNull()
    expect(parsePodBotGroups('null')).toBeNull()
  })

  it('round-trips groups, memberships (also of bots the host no longer lists) and folds', () => {
    expect(parsePodBotGroups(serializePodBotGroups(state))).toEqual(state)
  })

  it('drops each damaged part on its own and keeps the rest', () => {
    const parsed = parsePodBotGroups(
      JSON.stringify({
        groups: [
          { id: 'work', name: '  仕事  ' },
          { id: 'work', name: '同じ ID' },
          { id: 'copy', name: '仕事' },
          { id: 'blank', name: '   ' },
          { id: POD_GROUP_OTHER, name: '予約済み' },
          { id: 7, name: '数値 ID' },
          { name: 'ID なし' },
          'text',
          null,
          { id: 'dev', name: '個人開発' }
        ],
        memberOf: { a: 'work', b: 'gone-group', c: 3, '': 'work', d: 'dev' },
        collapsed: ['dev', 'dev', 'gone-group', 5, POD_GROUP_OTHER]
      })
    )
    expect(parsed?.groups).toEqual([
      { id: 'work', name: '仕事' },
      { id: 'dev', name: '個人開発' }
    ])
    expect([...(parsed?.memberOf ?? [])]).toEqual([
      ['a', 'work'],
      ['d', 'dev']
    ])
    expect(parsed?.collapsed).toEqual(['dev', POD_GROUP_OTHER])
  })

  it('reads groups without memberships or folds, and cuts more groups than the cap', () => {
    expect(parsePodBotGroups('{"groups":[{"id":"a","name":"A"}]}')).toEqual({
      groups: [{ id: 'a', name: 'A' }],
      memberOf: new Map(),
      collapsed: []
    })
    const many = {
      groups: Array.from({ length: POD_GROUP_MAX + 4 }, (_, index) => ({
        id: `g${index}`,
        name: `G${index}`
      })),
      memberOf: 'nope',
      collapsed: { g0: true }
    }
    const parsed = parsePodBotGroups(JSON.stringify(many))
    expect(parsed?.groups).toHaveLength(POD_GROUP_MAX)
    expect(parsed?.memberOf.size).toBe(0)
    expect(parsed?.collapsed).toEqual([])
  })

  it('gives a value every operation still applies to', () => {
    const parsed = parsePodBotGroups(serializePodBotGroups(state)) ?? state
    const next = applyPodGroupOp(parsed, { kind: 'remove', groupId: 'dev' })
    expect(next.groups).toEqual([{ id: 'work', name: '仕事' }])
    expect([...next.memberOf]).toEqual([['a', 'work']])
    expect(next.collapsed).toEqual([POD_GROUP_OTHER])
  })
})

describe('the group store', () => {
  it('saves and loads under the host key, apart from other hosts and the demo', async () => {
    const saved = new Map<string, string>()
    const storage = {
      getItem: async (key: string) => saved.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        saved.set(key, value)
      }
    }
    expect(podHostGroupsKey('host a/1')).toBe('podchat.botGroups.v1.host%20a%2F1')
    expect(POD_GROUPS_DEMO_STORAGE_KEY).not.toBe(POD_GROUPS_STORAGE_KEY)
    const a = createPodGroupStore(storage, podHostGroupsKey('a'))
    await a.save(state)
    expect([...saved.keys()]).toEqual(['podchat.botGroups.v1.a'])
    expect(await a.load()).toEqual(state)
    expect(await createPodGroupStore(storage, podHostGroupsKey('b')).load()).toBeNull()
    expect(await createPodGroupStore(storage, POD_GROUPS_DEMO_STORAGE_KEY).load()).toBeNull()
  })

  it('rejects a failed read and swallows a failed write', async () => {
    const store = createPodGroupStore({
      getItem: async () => {
        throw new Error('locked')
      },
      setItem: async () => {
        throw new Error('locked')
      }
    })
    await expect(store.load()).rejects.toThrow('locked')
    await expect(store.save(state)).resolves.toBeUndefined()
  })
})
