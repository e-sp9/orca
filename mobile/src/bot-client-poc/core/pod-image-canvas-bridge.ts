// The canvas a native screen lacks, reached in a small page of its own (a hidden WebView on the
// phone, an iframe in the web preview). This is the wire between the two: commands go in as plain
// objects and answers come back as JSON lines, both cut into parts so a photo of several megabytes
// never crosses in one piece. The page decodes one image and redraws parts of it as JPEG, which is
// all `podFitImage` asks of a canvas. Pure apart from the timers, so the protocol is unit-tested
// against a stand-in page.
import type { ClipboardImageDimensions } from '../../../../src/shared/clipboard/clipboard-image'
import type { LongImageTile } from '../../../../src/shared/clipboard/long-image-tiles'
import { PodImageCanvasError, type PodImageCanvas } from './pod-image-fit'

export type PodCanvasCommand =
  | { op: 'begin' }
  | { op: 'push'; part: string }
  | { op: 'load'; id: number; mimeType: string }
  | {
      op: 'draw'
      id: number
      source: LongImageTile
      size: ClipboardImageDimensions
      quality: number
    }
  | { op: 'release' }

/** Base64 characters per part, in and out: a multiple of four, so each part decodes on its own. */
export const POD_CANVAS_PART_CHARS = 512 * 1024
const POD_CANVAS_TIMEOUT_MS = 45_000

/**
 * The page. It keeps one decoded image, answers `load` with its size and `draw` with JPEG base64
 * in parts, and says `ready` once its script runs. It loads nothing from anywhere: the image comes
 * in as a data: URL, which a canvas may read back.
 */
export const POD_IMAGE_CANVAS_PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
(function () {
  var PART = ${POD_CANVAS_PART_CHARS};
  var parts = [];
  var image = null;
  function post(message) {
    var line = JSON.stringify(message);
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(line);
    } else {
      window.parent.postMessage(line, '*');
    }
  }
  function draw(command) {
    if (!image) {
      throw new Error('No image is loaded');
    }
    var canvas = document.createElement('canvas');
    canvas.width = command.size.width;
    canvas.height = command.size.height;
    try {
      var context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Failed to encode image');
      }
      // JPEG has no alpha, so transparent pixels would otherwise turn black.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      var source = command.source;
      context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
      var url = canvas.toDataURL('image/jpeg', command.quality);
      var head = 'data:image/jpeg;base64,';
      if (url.indexOf(head) !== 0 || url.length === head.length) {
        throw new Error('Failed to encode image');
      }
      return url.slice(head.length);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  window.podImageCanvas = function (command) {
    try {
      if (command.op === 'begin') {
        parts = [];
      } else if (command.op === 'push') {
        parts.push(command.part);
      } else if (command.op === 'release') {
        parts = [];
        if (image) {
          image.src = '';
        }
        image = null;
      } else if (command.op === 'load') {
        var next = new Image();
        next.onload = function () {
          image = next;
          post({ id: command.id, ok: true, width: next.naturalWidth, height: next.naturalHeight });
        };
        next.onerror = function () {
          post({ id: command.id, ok: false, reason: 'decode' });
        };
        next.src = 'data:' + command.mimeType + ';base64,' + parts.join('');
        parts = [];
      } else if (command.op === 'draw') {
        var encoded = draw(command);
        for (var at = 0; at < encoded.length; at += PART) {
          post({ id: command.id, ok: true, part: encoded.slice(at, at + PART), last: at + PART >= encoded.length });
        }
      }
    } catch (error) {
      post({ id: command.id, ok: false, reason: 'failed', message: String((error && error.message) || error) });
    }
  };
  post({ ready: true });
})();
</script></body></html>`

/** The script that hands one command to the page (the trailing `true` is what a WebView wants). */
export function podImageCanvasScript(command: PodCanvasCommand): string {
  return `window.podImageCanvas&&window.podImageCanvas(${JSON.stringify(command)});true;`
}

type Waiting = {
  parts: string[]
  resolve: (answer: { width: number; height: number } | { base64: string } | null) => void
  reject: (failure: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function field(message: object, name: string): unknown {
  return name in message ? (message as Record<string, unknown>)[name] : undefined
}

export type PodImageCanvasBridge = {
  canvas: PodImageCanvas
  /** One line the page sent. */
  receive: (line: string) => void
  /** The page is gone (its process died, its view was taken down): what waited on it fails. */
  lost: () => void
}

export function createPodImageCanvasBridge(options: {
  /** Hands a command to the page; throws when there is no page to hand it to. */
  send: (command: PodCanvasCommand) => void
  /** Brings the page up if it is not there yet; `ready` is waited for after it. */
  wake?: () => void
  timeoutMs?: number
}): PodImageCanvasBridge {
  const timeoutMs = options.timeoutMs ?? POD_CANVAS_TIMEOUT_MS
  const waiting = new Map<number, Waiting>()
  let nextId = 1
  let ready = false
  let readyWaiters: { resolve: () => void; reject: (failure: Error) => void }[] = []

  const whenReady = (): Promise<void> => {
    if (ready) {
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        resolve: () => {
          clearTimeout(timer)
          resolve()
        },
        reject: (failure: Error) => {
          clearTimeout(timer)
          reject(failure)
        }
      }
      const timer = setTimeout(() => {
        readyWaiters = readyWaiters.filter((each) => each !== waiter)
        reject(new PodImageCanvasError('The image canvas did not start'))
      }, timeoutMs)
      readyWaiters.push(waiter)
    })
  }

  const send = (command: PodCanvasCommand): void => {
    try {
      options.send(command)
    } catch (failure) {
      throw new PodImageCanvasError(
        failure instanceof Error ? failure.message : 'The image canvas is not there'
      )
    }
  }

  const ask = <T extends { width: number; height: number } | { base64: string } | null>(
    command: (id: number) => PodCanvasCommand
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = nextId
      nextId += 1
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new PodImageCanvasError('The image canvas did not answer'))
      }, timeoutMs)
      waiting.set(id, {
        parts: [],
        resolve: (answer) => resolve(answer as T),
        reject,
        timer
      })
      try {
        send(command(id))
      } catch (failure) {
        clearTimeout(timer)
        waiting.delete(id)
        reject(failure instanceof Error ? failure : new PodImageCanvasError('send failed'))
      }
    })

  const settle = (id: number): Waiting | undefined => {
    const entry = waiting.get(id)
    if (entry) {
      clearTimeout(entry.timer)
      waiting.delete(id)
    }
    return entry
  }

  return {
    canvas: {
      async load(base64, mimeType) {
        options.wake?.()
        await whenReady()
        send({ op: 'begin' })
        for (let at = 0; at < base64.length; at += POD_CANVAS_PART_CHARS) {
          send({ op: 'push', part: base64.slice(at, at + POD_CANVAS_PART_CHARS) })
        }
        return ask<{ width: number; height: number } | null>((id) => ({
          op: 'load',
          id,
          mimeType
        }))
      },
      async draw(source, size, quality) {
        const drawn = await ask<{ base64: string }>((id) => ({
          op: 'draw',
          id,
          source,
          size,
          quality
        }))
        return drawn.base64
      },
      release() {
        if (ready) {
          try {
            options.send({ op: 'release' })
          } catch {
            // Nothing is held by a page that is not there.
          }
        }
      }
    },
    receive(line) {
      let message: unknown
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      if (typeof message !== 'object' || message === null) {
        return
      }
      if (field(message, 'ready') === true) {
        ready = true
        const waiters = readyWaiters
        readyWaiters = []
        waiters.forEach((waiter) => waiter.resolve())
        return
      }
      const id = field(message, 'id')
      if (typeof id !== 'number') {
        return
      }
      if (field(message, 'ok') !== true) {
        const entry = settle(id)
        if (field(message, 'reason') === 'decode') {
          // The canvas can't read this format: the caller decides what that means.
          entry?.resolve(null)
        } else {
          const said = field(message, 'message')
          entry?.reject(
            new PodImageCanvasError(typeof said === 'string' ? said : 'The image canvas failed')
          )
        }
        return
      }
      const part = field(message, 'part')
      if (typeof part === 'string') {
        const entry = waiting.get(id)
        entry?.parts.push(part)
        if (entry && field(message, 'last') === true) {
          settle(id)
          entry.resolve({ base64: entry.parts.join('') })
        }
        return
      }
      const width = field(message, 'width')
      const height = field(message, 'height')
      if (typeof width === 'number' && typeof height === 'number') {
        settle(id)?.resolve({ width, height })
      }
    },
    lost() {
      ready = false
      const failure = new PodImageCanvasError('The image canvas went away')
      const waiters = readyWaiters
      readyWaiters = []
      waiters.forEach((waiter) => waiter.reject(failure))
      const left = Array.from(waiting.values())
      waiting.clear()
      for (const entry of left) {
        clearTimeout(entry.timer)
        entry.reject(failure)
      }
    }
  }
}
