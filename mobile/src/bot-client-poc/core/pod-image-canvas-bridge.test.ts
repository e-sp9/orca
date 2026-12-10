import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPodImageCanvasBridge,
  POD_CANVAS_PART_CHARS,
  POD_IMAGE_CANVAS_PAGE,
  podImageCanvasScript,
  type PodCanvasCommand,
  type PodImageCanvasBridge
} from './pod-image-canvas-bridge'
import { PodImageCanvasError } from './pod-image-fit'

/** Stands in for the page: gathers the parts, then answers as the page's script does. */
function fakePage(answer: {
  size?: { width: number; height: number } | null
  drawn?: string
  fail?: string
}) {
  const commands: PodCanvasCommand[] = []
  const loaded: string[] = []
  let parts: string[] = []
  let bridge: PodImageCanvasBridge | null = null
  const post = (message: unknown) => bridge?.receive(JSON.stringify(message))
  const send = (command: PodCanvasCommand): void => {
    commands.push(command)
    if (command.op === 'begin') {
      parts = []
    } else if (command.op === 'push') {
      parts.push(command.part)
    } else if (command.op === 'load') {
      loaded.push(parts.join(''))
      parts = []
      const size = answer.size
      queueMicrotask(() =>
        post(
          size
            ? { id: command.id, ok: true, ...size }
            : { id: command.id, ok: false, reason: 'decode' }
        )
      )
    } else if (command.op === 'draw') {
      queueMicrotask(() => {
        if (answer.fail) {
          post({ id: command.id, ok: false, reason: 'failed', message: answer.fail })
          return
        }
        const drawn = answer.drawn ?? ''
        for (let at = 0; at < drawn.length; at += POD_CANVAS_PART_CHARS) {
          post({
            id: command.id,
            ok: true,
            part: drawn.slice(at, at + POD_CANVAS_PART_CHARS),
            last: at + POD_CANVAS_PART_CHARS >= drawn.length
          })
        }
      })
    }
  }
  return {
    commands,
    loaded,
    send,
    attach: (made: PodImageCanvasBridge) => {
      bridge = made
    },
    ready: () => post({ ready: true })
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createPodImageCanvasBridge', () => {
  it('hands a picture over in parts and reads its size back', async () => {
    const page = fakePage({ size: { width: 4000, height: 3000 } })
    let woken = 0
    const bridge = createPodImageCanvasBridge({ send: page.send, wake: () => (woken += 1) })
    page.attach(bridge)
    const picture = 'A'.repeat(POD_CANVAS_PART_CHARS * 2 + 8)
    const loading = bridge.canvas.load(picture, 'image/jpeg')
    // Nothing goes to a page that has not said it is ready.
    expect(page.commands).toEqual([])
    expect(woken).toBe(1)
    page.ready()
    expect(await loading).toEqual({ width: 4000, height: 3000 })
    expect(page.commands.map((command) => command.op)).toEqual([
      'begin',
      'push',
      'push',
      'push',
      'load'
    ])
    expect(page.loaded).toEqual([picture])
    expect(page.commands.at(-1)).toMatchObject({ op: 'load', mimeType: 'image/jpeg' })
  })

  it('joins a drawing that comes back in parts', async () => {
    const drawn = 'B'.repeat(POD_CANVAS_PART_CHARS + 12)
    const page = fakePage({ size: { width: 10, height: 10 }, drawn })
    const bridge = createPodImageCanvasBridge({ send: page.send })
    page.attach(bridge)
    page.ready()
    await bridge.canvas.load('AAAA', 'image/png')
    const source = { x: 0, y: 100, width: 1080, height: 2000 }
    const size = { width: 1080, height: 2000 }
    expect(await bridge.canvas.draw(source, size, 0.85)).toBe(drawn)
    expect(page.commands.at(-1)).toMatchObject({ op: 'draw', source, size, quality: 0.85 })
  })

  it('reads a picture the page cannot decode as null, and a failed draw as an error', async () => {
    const page = fakePage({ size: null, fail: 'Failed to encode image' })
    const bridge = createPodImageCanvasBridge({ send: page.send })
    page.attach(bridge)
    page.ready()
    expect(await bridge.canvas.load('AAAA', 'image/heic')).toBeNull()
    const failed = bridge.canvas.draw(
      { x: 0, y: 0, width: 1, height: 1 },
      { width: 1, height: 1 },
      0.85
    )
    await expect(failed).rejects.toBeInstanceOf(PodImageCanvasError)
    await expect(failed).rejects.toThrow('Failed to encode image')
  })

  it('fails instead of waiting for ever when the page never starts or never answers', async () => {
    vi.useFakeTimers()
    const silent = createPodImageCanvasBridge({ send: () => {}, timeoutMs: 1000 })
    const never = silent.canvas.load('AAAA', 'image/png')
    const starts = expect(never).rejects.toThrow('did not start')
    await vi.advanceTimersByTimeAsync(1000)
    await starts

    const mute = createPodImageCanvasBridge({ send: () => {}, timeoutMs: 1000 })
    mute.receive(JSON.stringify({ ready: true }))
    const unanswered = mute.canvas.load('AAAA', 'image/png')
    const answers = expect(unanswered).rejects.toThrow('did not answer')
    await vi.advanceTimersByTimeAsync(1000)
    await answers
  })

  it('fails what waited when the page goes away or cannot be reached', async () => {
    const gone = createPodImageCanvasBridge({ send: () => {} })
    gone.receive(JSON.stringify({ ready: true }))
    const waiting = gone.canvas.load('AAAA', 'image/png')
    await Promise.resolve()
    gone.lost()
    await expect(waiting).rejects.toThrow('went away')

    const unmounted = createPodImageCanvasBridge({
      send: () => {
        throw new Error('The image canvas is not mounted')
      }
    })
    unmounted.receive(JSON.stringify({ ready: true }))
    await expect(unmounted.canvas.load('AAAA', 'image/png')).rejects.toBeInstanceOf(
      PodImageCanvasError
    )
    // Letting go of nothing is not an error.
    expect(() => unmounted.canvas.release()).not.toThrow()
  })

  it('ignores lines that are not the page’s answers', () => {
    const bridge = createPodImageCanvasBridge({ send: () => {} })
    expect(() => {
      bridge.receive('not json')
      bridge.receive('null')
      bridge.receive(JSON.stringify({ id: 99, ok: true, width: 1, height: 1 }))
      bridge.receive(JSON.stringify({ id: 'x' }))
    }).not.toThrow()
  })
})

describe('the page', () => {
  it('is handed each command as one script a WebView can run', () => {
    const script = podImageCanvasScript({ op: 'push', part: 'a"b\\c</script>' })
    expect(script.endsWith('true;')).toBe(true)
    // The part travels as a JSON string: quotes and backslashes cannot end it.
    expect(script).toContain(JSON.stringify('a"b\\c</script>'))
  })

  it('loads nothing from anywhere and draws on white as JPEG', () => {
    expect(POD_IMAGE_CANVAS_PAGE).not.toMatch(/https?:\/\//)
    expect(POD_IMAGE_CANVAS_PAGE).toContain("toDataURL('image/jpeg'")
    expect(POD_IMAGE_CANVAS_PAGE).toContain("fillStyle = '#ffffff'")
    expect(POD_IMAGE_CANVAS_PAGE).toContain(`var PART = ${POD_CANVAS_PART_CHARS};`)
  })
})
