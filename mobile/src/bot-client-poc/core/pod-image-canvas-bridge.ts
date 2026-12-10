import {
  CLIPBOARD_IMAGE_MAX_BASE64_CHARS,
  CLIPBOARD_IMAGE_MAX_PIXELS,
  type ClipboardImageDimensions
} from '../../../../src/shared/clipboard/clipboard-image'
import type { LongImageTile } from '../../../../src/shared/clipboard/long-image-tiles'
import { POD_CANVAS_PART_CHARS } from './pod-image-canvas-page'
import { PodImageCanvasError, podIsImageBase64, type PodImageCanvas } from './pod-image-fit'

type CommandBody =
  | { op: 'push'; part: string }
  | { op: 'load'; mimeType: string }
  | { op: 'draw'; source: LongImageTile; size: ClipboardImageDimensions; quality: number }
  | { op: 'release' }

export type PodCanvasCommand = CommandBody & { id: number; generation: number }

const POD_CANVAS_TIMEOUT_MS = 45_000

/** The script that hands one command to the page (the trailing `true` is what a WebView wants). */
export function podImageCanvasScript(command: PodCanvasCommand): string {
  return `window.podImageCanvas&&window.podImageCanvas(${JSON.stringify(command)});true;`
}

type CanvasAnswer = ClipboardImageDimensions | string | null

type Waiting<T> = {
  resolve: (answer: T) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

type Pending = Waiting<CanvasAnswer> & {
  command: PodCanvasCommand
  parts: string[]
  length: number
}

function isMessage(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createPodImageCanvasBridge(options: {
  send: (command: PodCanvasCommand) => void
  wake?: (generation: number) => void
  reset?: (generation: number) => void
  timeoutMs?: number
}) {
  const timeoutMs = options.timeoutMs ?? POD_CANVAS_TIMEOUT_MS
  let generation = 0
  let nextId = 0
  let ready = false
  let starting: Waiting<void> | undefined
  let pending: Pending | undefined

  function lost(reason = 'The image canvas went away'): number {
    generation += 1
    ready = false
    const error = new PodImageCanvasError(reason)
    for (const wait of [starting, pending]) {
      if (wait) {
        clearTimeout(wait.timer)
        wait.reject(error)
      }
    }
    starting = undefined
    pending = undefined
    return generation
  }

  function reset(reason: string): void {
    const next = lost(reason)
    options.reset?.(next)
  }

  function ask(command: CommandBody, active: number): Promise<CanvasAnswer> {
    if (!ready || active !== generation || pending) {
      return Promise.reject(new PodImageCanvasError('The image canvas is unavailable'))
    }
    return new Promise((resolve, reject) => {
      const request = { ...command, id: ++nextId, generation }
      const timer = setTimeout(() => reset('The image canvas did not answer'), timeoutMs)
      pending = { command: request, parts: [], length: 0, resolve, reject, timer }
      try {
        options.send(request)
      } catch {
        reset('The image canvas could not be reached')
      }
    })
  }

  function settle(answer: CanvasAnswer): void {
    if (pending) {
      const { timer, resolve } = pending
      pending = undefined
      clearTimeout(timer)
      resolve(answer)
    }
  }

  const canvas: PodImageCanvas = {
    async load(base64, mimeType) {
      const active = generation
      options.wake?.(active)
      if (!ready) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reset('The image canvas did not start'), timeoutMs)
          starting = { timer, resolve, reject }
        })
      }
      for (let at = 0; at < base64.length; at += POD_CANVAS_PART_CHARS) {
        await ask({ op: 'push', part: base64.slice(at, at + POD_CANVAS_PART_CHARS) }, active)
      }
      const result = await ask({ op: 'load', mimeType }, active)
      return typeof result === 'string' ? null : result
    },
    async draw(source, size, quality) {
      const result = await ask({ op: 'draw', source, size, quality }, generation)
      if (typeof result !== 'string') {
        throw new PodImageCanvasError('The image canvas did not encode a JPEG')
      }
      return result
    },
    async release() {
      if (ready) {
        await ask({ op: 'release' }, generation).catch(() => {})
      }
    }
  }

  return {
    canvas,
    lost,
    get generation() {
      return generation
    },
    receive(line: string, sender: number) {
      if (sender !== generation || line.length > POD_CANVAS_PART_CHARS + 256) {
        return
      }
      let message: Record<string, unknown>
      try {
        const parsed: unknown = JSON.parse(line)
        if (!isMessage(parsed)) {
          return
        }
        message = parsed
      } catch {
        return
      }
      if (message.generation !== generation) {
        return
      }
      if (message.ready === true && Object.keys(message).length === 2) {
        ready = true
        if (starting) {
          clearTimeout(starting.timer)
          starting.resolve()
          starting = undefined
        }
        return
      }
      if (!pending || message.id !== pending.command.id) {
        return
      }

      const { op } = pending.command
      const keys = Object.keys(message).length
      const { ok, reason, width, height, part, last } = message
      if (message.op === op) {
        if (op === 'load' && ok === false && reason === 'decode' && keys === 5) {
          settle(null)
          return
        }
        if (ok === true) {
          if ((op === 'push' || op === 'release') && keys === 4) {
            settle(null)
            return
          }
          if (
            op === 'load' &&
            keys === 6 &&
            typeof width === 'number' &&
            Number.isSafeInteger(width) &&
            width > 0 &&
            typeof height === 'number' &&
            Number.isSafeInteger(height) &&
            height > 0 &&
            width * height <= CLIPBOARD_IMAGE_MAX_PIXELS
          ) {
            settle({ width, height })
            return
          }
          if (
            op === 'draw' &&
            keys === 6 &&
            typeof part === 'string' &&
            typeof last === 'boolean' &&
            part.length <= POD_CANVAS_PART_CHARS &&
            podIsImageBase64(part) &&
            (last || (part.length === POD_CANVAS_PART_CHARS && !part.endsWith('='))) &&
            pending.length + part.length <= CLIPBOARD_IMAGE_MAX_BASE64_CHARS
          ) {
            pending.parts.push(part)
            pending.length += part.length
            if (last) {
              settle(pending.parts.join(''))
            }
            return
          }
        }
      }
      reset('Invalid image canvas response')
    }
  }
}
