import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PodPictureLook } from './pod-avatar-look'
import {
  POD_HOST_PICTURE_MAX_SAVED_CHARS,
  POD_HOST_PICTURES_MAX,
  createPodHostPictures,
  parsePodHostPictures,
  podHostPicturesKey,
  resetPodHostPicturesMemory,
  serializePodHostPictures,
  type PodHostPicture
} from './pod-host-pictures'
import { TEAL, WHITE, CLEAR, BLACK, testPngUri } from './pod-png.test-fixture'

const KEY = podHostPicturesKey('host')
const flush = async () => {
  for (let turn = 0; turn < 6; turn += 1) {
    await Promise.resolve()
  }
}

function memory(initial: Record<string, string> = {}) {
  const saved = new Map(Object.entries(initial))
  return {
    saved,
    storage: {
      getItem: vi.fn(async (key: string) => saved.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => {
        saved.set(key, value)
      })
    }
  }
}

function picture(tag: string, extra: Partial<PodHostPicture> = {}): PodHostPicture {
  return {
    tag,
    uri: 'data:image/png;base64,AAAA',
    color: '#0E9F9D',
    tone: 'mid',
    opaque: false,
    ...extra
  }
}

const LOOK: PodPictureLook = { color: '#0E9F9D', tone: 'mid', opaque: false }

/** A reader whose answers the test releases one by one. */
function heldReader() {
  const asked: string[] = []
  const waiting: Array<(uri: string | null) => void> = []
  return {
    asked,
    read: vi.fn(
      (botId: string) =>
        new Promise<string | null>((resolve) => {
          asked.push(botId)
          waiting.push(resolve)
        })
    ),
    answer: async (uri: string | null) => {
      waiting.shift()?.(uri)
      await flush()
    },
    get open() {
      return waiting.length
    }
  }
}

afterEach(() => {
  resetPodHostPicturesMemory()
  vi.useRealTimers()
})

describe('podHostPicturesKey and the saved value', () => {
  it('keeps each host apart', () => {
    expect(podHostPicturesKey('host a/1')).toBe('podchat.hostBotAvatars.v1.host%20a%2F1')
  })

  it('reads back what was saved and drops anything malformed, entry by entry', () => {
    const raw = JSON.stringify({
      a: picture('upload:v1'),
      b: picture('mascot:A1'),
      c: { ...picture('upload:v1'), uri: 'https://example.com/a.png' },
      d: { ...picture('upload:v1'), color: 'teal' },
      e: { ...picture('upload:v1'), tone: 'bright' },
      f: picture('upload:v2', { color: null, tone: 'light', opaque: true }),
      g: 'upload:v1'
    })
    expect([...(parsePodHostPictures(raw) ?? [])].map(([id]) => id)).toEqual(['a', 'f'])
    expect(parsePodHostPictures('not json')).toBeNull()
    expect(parsePodHostPictures(null)).toBeNull()
    expect(parsePodHostPictures('[]')).toBeNull()
  })

  it('saves the most recently read pictures within its budget, and never one too large', () => {
    const many = new Map(
      Array.from({ length: POD_HOST_PICTURES_MAX + 4 }, (_, index) => [
        `b${index}`,
        picture('upload:v1')
      ])
    )
    many.set(
      'huge',
      picture('upload:v1', {
        uri: `data:image/png;base64,${'A'.repeat(POD_HOST_PICTURE_MAX_SAVED_CHARS)}`
      })
    )
    const parsed = parsePodHostPictures(serializePodHostPictures(many))
    expect(parsed?.size).toBe(POD_HOST_PICTURES_MAX - 1)
    expect(parsed?.has('huge')).toBe(false)
    expect(parsed?.has(`b${POD_HOST_PICTURES_MAX + 3}`)).toBe(true)
    expect(parsed?.has('b0')).toBe(false)
  })
})

describe('createPodHostPictures', () => {
  it('reads each upload once, with its look, and saves it under the host key', async () => {
    vi.useFakeTimers()
    const { saved, storage } = memory()
    const read = vi.fn(async (_botId: string) => testPngUri({ background: CLEAR, block: TEAL }))
    const pictures = createPodHostPictures({ key: KEY, storage, read })
    pictures.sync(
      [{ id: 'a', avatar: 'upload:v1' }, { id: 'b', avatar: 'mascot:A1' }, { id: 'c' }],
      true
    )
    await flush()
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0]?.[0]).toBe('a')
    expect(pictures.current().get('a')).toMatchObject({
      tag: 'upload:v1',
      color: '#0E9F9D',
      tone: 'mid'
    })
    await vi.advanceTimersByTimeAsync(500)
    expect(parsePodHostPictures(saved.get(KEY) ?? null)?.get('a')?.tag).toBe('upload:v1')
    // The same version again: nothing is read.
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('shows a saved picture at once on the next start and reads nothing while its version holds', async () => {
    const { storage } = memory({ [KEY]: JSON.stringify({ a: picture('upload:v1') }) })
    const read = vi.fn(async () => null)
    const pictures = createPodHostPictures({ key: KEY, storage, read, look: () => LOOK })
    const seen = vi.fn()
    pictures.subscribe(seen)
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(pictures.current().get('a')?.tag).toBe('upload:v1')
    expect(seen).toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it('reads again when the desktop moves the version, keeping the old picture until then', async () => {
    const { storage } = memory({ [KEY]: JSON.stringify({ a: picture('upload:v1') }) })
    const reader = heldReader()
    const pictures = createPodHostPictures({
      key: KEY,
      storage,
      read: reader.read,
      look: () => LOOK
    })
    pictures.sync([{ id: 'a', avatar: 'upload:v2' }], true)
    await flush()
    expect(reader.asked).toEqual(['a'])
    expect(pictures.current().get('a')?.tag).toBe('upload:v1')
    await reader.answer('data:image/png;base64,BBBB')
    expect(pictures.current().get('a')).toMatchObject({
      tag: 'upload:v2',
      uri: 'data:image/png;base64,BBBB'
    })
  })

  it('forgets the pictures of bots a complete list no longer has with an upload, and only then', async () => {
    const { storage } = memory({
      [KEY]: JSON.stringify({
        a: picture('upload:v1'),
        b: picture('upload:v1'),
        c: picture('upload:v1')
      })
    })
    const pictures = createPodHostPictures({ key: KEY, storage, read: async () => null })
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], false)
    await flush()
    expect([...pictures.current().keys()]).toEqual(['a', 'b', 'c'])
    pictures.sync(
      [
        { id: 'a', avatar: 'upload:v1' },
        { id: 'b', avatar: 'mascot:A1' }
      ],
      true
    )
    await flush()
    expect([...pictures.current().keys()]).toEqual(['a'])
  })

  it('keeps at most two reads out at once and never blocks on them', async () => {
    const reader = heldReader()
    const pictures = createPodHostPictures({
      key: KEY,
      storage: null,
      read: reader.read,
      look: () => LOOK
    })
    const bots = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, avatar: `upload:${id}` }))
    pictures.sync(bots, true)
    await flush()
    expect(reader.asked).toEqual(['a', 'b'])
    expect(reader.open).toBe(2)
    await reader.answer('data:image/png;base64,AAAA')
    expect(reader.asked).toEqual(['a', 'b', 'c'])
    await reader.answer(null)
    await reader.answer('data:image/png;base64,AAAA')
    await reader.answer('data:image/png;base64,AAAA')
    await reader.answer('data:image/png;base64,AAAA')
    expect(reader.asked).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect([...pictures.current().keys()].sort()).toEqual(['a', 'c', 'd', 'e'])
    // A version the host answered no picture for is not asked again this run.
    pictures.sync(bots, true)
    await flush()
    expect(reader.asked).toHaveLength(5)
  })

  it('reads a failed picture again with the next list, and still draws when storage fails', async () => {
    const storage = {
      getItem: vi.fn(async () => {
        throw new Error('locked')
      }),
      setItem: vi.fn(async () => {
        throw new Error('full')
      })
    }
    let fail = true
    const read = vi.fn(async () => {
      if (fail) {
        throw new Error('link dropped')
      }
      return testPngUri({ background: CLEAR, block: WHITE, mark: BLACK })
    })
    vi.useFakeTimers()
    const pictures = createPodHostPictures({ key: KEY, storage, read })
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(pictures.current().size).toBe(0)
    fail = false
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(read).toHaveBeenCalledTimes(2)
    expect(pictures.current().get('a')).toMatchObject({ tone: 'light', color: '#FFFFFF' })
    await vi.advanceTimersByTimeAsync(500)
    expect(storage.setItem).toHaveBeenCalled()
  })

  it('drops what a closed screen was reading, and reads again once synced again', async () => {
    const reader = heldReader()
    const pictures = createPodHostPictures({
      key: KEY,
      storage: null,
      read: reader.read,
      look: () => LOOK
    })
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    pictures.close()
    await reader.answer('data:image/png;base64,AAAA')
    expect(pictures.current().size).toBe(0)
    pictures.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(reader.asked).toEqual(['a', 'a'])
    await reader.answer('data:image/png;base64,AAAA')
    expect(pictures.current().get('a')?.tag).toBe('upload:v1')
  })

  it("shares one host's pictures across screens, apart from other hosts", async () => {
    const read = vi.fn(async () => 'data:image/png;base64,AAAA')
    const first = createPodHostPictures({ key: KEY, storage: null, read, look: () => LOOK })
    first.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    first.close()
    const again = createPodHostPictures({ key: KEY, storage: null, read, look: () => LOOK })
    again.sync([{ id: 'a', avatar: 'upload:v1' }], true)
    await flush()
    expect(again.current().get('a')?.tag).toBe('upload:v1')
    expect(read).toHaveBeenCalledTimes(1)
    const other = createPodHostPictures({
      key: podHostPicturesKey('other'),
      storage: null,
      read,
      look: () => LOOK
    })
    expect(other.current().size).toBe(0)
  })
})
