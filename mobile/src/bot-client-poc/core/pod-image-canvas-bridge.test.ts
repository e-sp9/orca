import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPodImageCanvasBridge, type PodCanvasCommand } from './pod-image-canvas-bridge'
import { POD_CANVAS_PART_CHARS, podImageCanvasPage } from './pod-image-canvas-page'

type Bridge = ReturnType<typeof createPodImageCanvasBridge>
type ReplyFields = {
  ok: boolean
  width?: number
  height?: number
  part?: string
  last?: boolean
  reason?: string
}

function ready(bridge: Bridge, generation = bridge.generation) {
  bridge.receive(JSON.stringify({ ready: true, generation }), generation)
}

function reply(bridge: Bridge, command: PodCanvasCommand, fields: ReplyFields) {
  const { generation, id, op } = command
  bridge.receive(JSON.stringify({ id, op, generation, ...fields }), generation)
}

const tile = { x: 0, y: 0, width: 1, height: 1 }

afterEach(() => vi.useRealTimers())

describe('image canvas transport', () => {
  it('keeps only one input chunk in flight and reassembles bounded JPEG chunks', async () => {
    const commands: PodCanvasCommand[] = []
    const bridge = createPodImageCanvasBridge({ send: (command) => commands.push(command) })
    const load = bridge.canvas.load('A'.repeat(POD_CANVAS_PART_CHARS) + 'AAAA', 'image/jpeg')
    expect(commands).toEqual([])
    ready(bridge)
    await Promise.resolve()
    expect(commands.map((command) => command.op)).toEqual(['push'])
    reply(bridge, commands[0]!, { ok: true })
    await Promise.resolve()
    expect(commands.map((command) => command.op)).toEqual(['push', 'push'])
    reply(bridge, commands[1]!, { ok: true })
    await Promise.resolve()
    reply(bridge, commands[2]!, { ok: true, width: 14, height: 10 })
    await expect(load).resolves.toEqual({ width: 14, height: 10 })
    const jpeg = 'B'.repeat(POD_CANVAS_PART_CHARS)
    const draw = bridge.canvas.draw(tile, tile, 0.85)
    reply(bridge, commands[3]!, { ok: true, part: jpeg, last: false })
    reply(bridge, commands[3]!, { ok: true, part: 'AAAA', last: true })
    await expect(draw).resolves.toBe(jpeg + 'AAAA')
  })

  it.each([
    { ok: true, width: 1, height: 1 },
    { ok: true, part: '<tag', last: true },
    { ok: true, part: 'AA=A', last: true },
    { ok: true, part: 'AAAA', last: false },
    { ok: false, reason: 'decode' }
  ])('rejects a draw response outside its schema (%j)', async (bad) => {
    const commands: PodCanvasCommand[] = []
    const bridge = createPodImageCanvasBridge({ send: (command) => commands.push(command) })
    ready(bridge)
    const draw = bridge.canvas.draw(tile, tile, 0.85)
    reply(bridge, commands[0]!, bad)
    await expect(draw).rejects.toThrow('Invalid image canvas response')
  })

  it('rejects oversized JPEG chunks and cumulative output', async () => {
    vi.useFakeTimers()
    const commands: PodCanvasCommand[] = []
    const bridge = createPodImageCanvasBridge({
      send: (command) => commands.push(command),
      timeoutMs: 1
    })
    const part = 'A'.repeat(POD_CANVAS_PART_CHARS)
    ready(bridge)
    const oversized = bridge.canvas.draw(tile, tile, 0.85)
    const timesOut = expect(oversized).rejects.toThrow('did not answer')
    reply(bridge, commands[0]!, { ok: true, part: part + 'A'.repeat(512), last: true })
    await vi.advanceTimersByTimeAsync(1)
    await timesOut
    ready(bridge)
    const draw = bridge.canvas.draw(tile, tile, 0.85)
    const fails = expect(draw).rejects.toThrow('Invalid image canvas response')
    for (let index = 0; index <= 48; index += 1) {
      reply(bridge, commands[1]!, { ok: true, part, last: false })
    }
    await fails
  })

  it.each([0, -3, 2.5, Number.MAX_SAFE_INTEGER + 1])('rejects unsafe width %s', async (width) => {
    const commands: PodCanvasCommand[] = []
    const bridge = createPodImageCanvasBridge({ send: (command) => commands.push(command) })
    ready(bridge)
    const load = bridge.canvas.load('AAAA', 'image/png')
    reply(bridge, commands[0]!, { ok: true })
    await Promise.resolve()
    reply(bridge, commands[1]!, { ok: true, width, height: 12 })
    await expect(load).rejects.toThrow('Invalid image canvas response')
  })

  it('invalidates timed-out and unmounted pages and accepts a fresh generation', async () => {
    vi.useFakeTimers()
    const commands: PodCanvasCommand[] = []
    const remounts: number[] = []
    const bridge = createPodImageCanvasBridge({
      send: (command) => commands.push(command),
      reset: (generation) => remounts.push(generation),
      timeoutMs: 100
    })
    const beforeReady = bridge.canvas.load('AAAA', 'image/png')
    bridge.lost()
    await expect(beforeReady).rejects.toThrow('went away')
    const first = bridge.canvas.load('AAAA', 'image/png')
    const timeout = expect(first).rejects.toThrow('did not answer')
    ready(bridge, 0)
    await Promise.resolve()
    expect(commands).toEqual([])
    ready(bridge, 1)
    await Promise.resolve()
    reply(bridge, commands[0]!, { ok: true })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(100)
    await timeout
    expect(remounts).toEqual([2])

    const next = bridge.canvas.load('BBBB', 'image/png')
    reply(bridge, commands[1]!, { ok: true, width: 1, height: 1 })
    ready(bridge, 2)
    await Promise.resolve()
    reply(bridge, commands[2]!, { ok: true })
    await Promise.resolve()
    reply(bridge, commands[3]!, { ok: true, width: 2, height: 3 })
    await expect(next).resolves.toEqual({ width: 2, height: 3 })
  })
})

it('the fixed page discards late image callbacks after release or a newer load', () => {
  const script = podImageCanvasPage(7).split('<script>')[1]!.split('</script>')[0]!
  const messages: unknown[] = []
  const decoded: Image[] = []
  const window = {
    ReactNativeWebView: { postMessage: (line: string) => messages.push(JSON.parse(line)) },
    podImageCanvas: (_command: PodCanvasCommand) => {}
  }
  class Image {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 1
    naturalHeight = 2
    constructor() {
      decoded.push(this)
    }
    removeAttribute() {}
  }
  runInNewContext(script, { window, Image })
  window.podImageCanvas({ op: 'load', generation: 6, id: 1, mimeType: 'image/png' })
  expect(decoded).toHaveLength(0)
  window.podImageCanvas({ op: 'load', generation: 7, id: 2, mimeType: 'image/png' })
  const { onload, onerror } = decoded[0]!
  window.podImageCanvas({ op: 'release', generation: 7, id: 3 })
  window.podImageCanvas({ op: 'load', generation: 7, id: 4, mimeType: 'image/png' })
  onload!()
  onerror!()
  decoded[1]!.onload!()
  expect(messages).toEqual([
    { ready: true, generation: 7 },
    { ok: true, op: 'release', id: 3, generation: 7 },
    { ok: true, op: 'load', id: 4, generation: 7, width: 1, height: 2 }
  ])
})
