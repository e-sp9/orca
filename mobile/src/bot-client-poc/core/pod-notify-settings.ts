import * as z from 'zod'
import { createPodJsonStore, type PodKeyValueStorage } from './pod-stored'
import { podWatermark } from './pod-notify-model'

const settings = z.object({
  enabledAt: z.number().optional(),
  enabled: z.boolean().default(false),
  keepAlive: z.boolean().default(false),
  replies: z.boolean().default(true),
  questions: z.boolean().default(true),
  awayOnly: z.boolean().default(false)
})
export type PodNotifySettings = z.infer<typeof settings>
export const POD_NOTIFY_DEFAULTS = settings.parse({})

function read<T>(raw: string | null, schema: z.ZodType<T>): T | null {
  try {
    return raw ? schema.parse(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

const storedSettings = settings.extend({ v: z.union([z.literal(1), z.literal(2)]).optional() })

export function podNotifySettings(storage: PodKeyValueStorage, demo = false) {
  const store = createPodJsonStore(
    storage,
    demo ? 'podchat.notify.settings.v1.demo' : 'podchat.notify.settings.v1',
    {
      parse: (raw) => read(raw, storedSettings),
      serialize: (value: PodNotifySettings) => JSON.stringify({ ...value, v: 2 })
    },
    { reportWriteFailure: true }
  )
  return {
    ...store,
    async load(): Promise<PodNotifySettings | null> {
      const saved = await store.load()
      if (!saved) {
        return null
      }
      const { v, ...value } = saved
      if (v !== 2) {
        value.awayOnly = false
        try {
          await store.save(value)
        } catch {
          // A failed migration write can be retried on the next load.
        }
      }
      return value
    }
  }
}

export function podWatermarkKey(hostId: string) {
  return `podchat.notify.watermark.v1.${hostId}`
}

const storedWatermark = podWatermark.extend({ enabledAt: settings.shape.enabledAt })

export function podNotifyWatermark(
  storage: PodKeyValueStorage,
  hostId: string,
  enabledAt?: number
) {
  return createPodJsonStore(storage, podWatermarkKey(hostId), {
    parse(raw) {
      const saved = read(raw, storedWatermark)
      return saved && saved.enabledAt === enabledAt ? { epoch: saved.epoch, seq: saved.seq } : null
    },
    serialize: (mark: z.infer<typeof podWatermark>) => JSON.stringify({ ...mark, enabledAt })
  })
}
