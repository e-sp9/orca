import { CLIPBOARD_IMAGE_MAX_BASE64_CHARS } from '../../../../src/shared/clipboard/clipboard-image'

export const POD_CANVAS_PART_CHARS = 512 * 1024

export function podImageCanvasPage(generation: number): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
</head><body><script>
(function () {
  var PART = ${POD_CANVAS_PART_CHARS};
  var generation = ${generation};
  var parts = [];
  var length = 0;
  var loading = null;
  var image = null;
  function post(message) {
    message.generation = generation;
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
  function clearImage() {
    var discarded = loading || image;
    loading = null;
    image = null;
    if (discarded) {
      discarded.onload = null;
      discarded.onerror = null;
      discarded.removeAttribute('src');
    }
  }
  window.podImageCanvas = function (command) {
    if (command.generation !== generation) {
      return;
    }
    var reply = function (answer) {
      answer.id = command.id;
      answer.op = command.op;
      post(answer);
    };
    try {
      if (command.op === 'push') {
        length += command.part.length;
        if (command.part.length > PART || length > ${CLIPBOARD_IMAGE_MAX_BASE64_CHARS}) {
          throw new Error('Image input exceeds the canvas limit');
        }
        parts.push(command.part);
        reply({ ok: true });
      } else if (command.op === 'release') {
        parts = [];
        length = 0;
        clearImage();
        reply({ ok: true });
      } else if (command.op === 'load') {
        clearImage();
        var next = new Image();
        loading = next;
        next.onload = function () {
          if (loading !== next) return;
          loading = null;
          image = next;
          reply({ ok: true, width: next.naturalWidth, height: next.naturalHeight });
        };
        next.onerror = function () {
          if (loading !== next) return;
          clearImage();
          reply({ ok: false, reason: 'decode' });
        };
        var base64 = parts.join('');
        parts = [];
        length = 0;
        next.src = 'data:' + command.mimeType + ';base64,' + base64;
      } else if (command.op === 'draw') {
        var encoded = draw(command);
        if (encoded.length > ${CLIPBOARD_IMAGE_MAX_BASE64_CHARS}) {
          throw new Error('Encoded image exceeds the canvas limit');
        }
        for (var at = 0; at < encoded.length; at += PART) {
          reply({ ok: true, part: encoded.slice(at, at + PART), last: at + PART >= encoded.length });
        }
      }
    } catch (error) {
      reply({ ok: false, reason: 'failed' });
    }
  };
  post({ ready: true });
})();
</script></body></html>`
}
