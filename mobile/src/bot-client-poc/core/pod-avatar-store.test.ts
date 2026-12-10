import { describe, expect, it } from 'vitest'
import {
  POD_AVATARS_DEMO_STORAGE_KEY,
  POD_AVATARS_MAX,
  POD_AVATARS_STORAGE_KEY,
  applyPodAvatarOp,
  createPodAvatarStore,
  parsePodAvatars,
  podHostAvatarsKey,
  serializePodAvatars
} from './pod-avatar-store'
import type { PodAvatarChoice } from './pod-pals'

function memory(initial: [string, string][] = []) {
  const saved = new Map<string, string>(initial)
  return {
    saved,
    storage: {
      getItem: async (key: string) => saved.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        saved.set(key, value)
      }
    }
  }
}

describe('parsePodAvatars', () => {
  it('reads nothing usable as "nothing saved"', () => {
    expect(parsePodAvatars(null)).toBeNull()
    expect(parsePodAvatars('not json')).toBeNull()
    expect(parsePodAvatars('["a"]')).toBeNull()
    expect(parsePodAvatars('"cat"')).toBeNull()
    expect(parsePodAvatars('null')).toBeNull()
  })

  it('keeps known motifs and palette colours and drops the rest, part by part', () => {
    const parsed = parsePodAvatars(
      JSON.stringify({
        a: { motif: 'cat', color: '#EC4899' },
        b: { motif: 'dragon', color: '#22B573' },
        c: { motif: 'owl', color: 'red' },
        d: { motif: 'dragon', color: '#000000' },
        e: 'cat',
        f: null,
        '': { motif: 'cat' }
      })
    )
    expect([...(parsed ?? [])]).toEqual([
      ['a', { motif: 'cat', color: '#EC4899' }],
      ['b', { color: '#22B573' }],
      ['c', { motif: 'owl' }]
    ])
  })

  it('keeps a bot id that names an object member, as any other id', () => {
    const raw = '{"__proto__":{"motif":"fox"},"constructor":{"color":"#7C5CFC"}}'
    const parsed = parsePodAvatars(raw)
    expect(parsed?.get('__proto__')).toEqual({ motif: 'fox' })
    expect(parsed?.get('constructor')).toEqual({ color: '#7C5CFC' })
    expect(parsePodAvatars(serializePodAvatars(parsed ?? new Map()))).toEqual(parsed)
  })

  it('cuts a value with more entries than any host lists', () => {
    const many = Object.fromEntries(
      Array.from({ length: POD_AVATARS_MAX + 5 }, (_, index) => [`b${index}`, { motif: 'cat' }])
    )
    const parsed = parsePodAvatars(JSON.stringify(many))
    expect(parsed?.size).toBe(POD_AVATARS_MAX)
    expect(parsed?.has('b0')).toBe(false)
    expect(parsed?.has(`b${POD_AVATARS_MAX + 4}`)).toBe(true)
  })
})

describe('the avatar store', () => {
  it('saves and loads under the host key, apart from other hosts and the demo', async () => {
    const { saved, storage } = memory()
    expect(podHostAvatarsKey('host a/1')).toBe('podchat.botAvatars.v1.host%20a%2F1')
    expect(POD_AVATARS_DEMO_STORAGE_KEY).not.toBe(POD_AVATARS_STORAGE_KEY)
    const a = createPodAvatarStore(storage, podHostAvatarsKey('a'))
    const b = createPodAvatarStore(storage, podHostAvatarsKey('b'))
    expect(await a.load()).toBeNull()
    await a.save(new Map<string, PodAvatarChoice>([['bot', { motif: 'bear', color: '#F2A100' }]]))
    expect(saved.get('podchat.botAvatars.v1.a')).toBe('{"bot":{"motif":"bear","color":"#F2A100"}}')
    expect(await a.load()).toEqual(new Map([['bot', { motif: 'bear', color: '#F2A100' }]]))
    expect(await b.load()).toBeNull()
  })

  it('rejects a failed read (so it is never taken for an empty store) and swallows a failed write', async () => {
    const store = createPodAvatarStore({
      getItem: async () => {
        throw new Error('locked')
      },
      setItem: async () => {
        throw new Error('locked')
      }
    })
    await expect(store.load()).rejects.toThrow('locked')
    await expect(store.save(new Map())).resolves.toBeUndefined()
  })
})

describe('applyPodAvatarOp', () => {
  it('sets, adds to and resets a choice', () => {
    const one = applyPodAvatarOp(new Map(), { botId: 'a', choice: { motif: 'star' } })
    const two = applyPodAvatarOp(one, { botId: 'a', choice: { color: '#06AEDD' } })
    expect(two.get('a')).toEqual({ motif: 'star', color: '#06AEDD' })
    expect(applyPodAvatarOp(two, { botId: 'a', choice: null }).size).toBe(0)
  })
})
