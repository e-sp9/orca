import { getRuntimePathBasename } from '../../../../src/shared/file-access/cross-platform-path'
import { routeNativeChatHref } from '../../../../src/shared/native-chat/file-access/native-chat-href-routing'
import { validateRasterImageDataUri } from '../../../../src/shared/file-preview/image-data-uri'
import type { PodMdBlock, PodMdSpan } from './pod-markdown-model'
import { podSpansText } from './pod-markdown-model'

export type PodMedia = { kind: 'image' | 'html'; path: string; label: string }

const BAD_PATH = /^(?:[/\\]{2}|[a-z][a-z0-9+.-]*:(?![\\/]))|[\p{Cc}\u202a-\u202e\u2066-\u2069]/iu
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i

/** Hermes' URL implementation varies by release. Decode local file URLs as paths, never as network authorities. */
export function podHostPath(href: string): string | null {
  if (!href || href.length > 8192 || /^file:(?!\/\/(?:localhost)?\/)/i.test(href)) {
    return null
  }
  const local = href
    .replace(/^file:\/\/(?:localhost)?\/(?=[a-z]:\/)/i, '')
    .replace(/^file:\/\/(?:localhost)?/i, '')
  const route = routeNativeChatHref(local)
  if (
    route.kind !== 'file' ||
    BAD_PATH.test(route.pathText) ||
    /^(?![a-z]:[\\/])[a-z][\w+.-]*:/i.test(route.pathText)
  ) {
    return null
  }
  return route.pathText
}

export function podMediaTarget(href: string, title?: string): PodMedia | null {
  const path = podHostPath(href)
  if (!path) {
    return null
  }
  const kind = IMAGE.test(path) ? 'image' : /\.html?$/i.test(path) ? 'html' : null
  return kind ? { kind, path, label: title?.trim() || getRuntimePathBasename(path) } : null
}

export function podImageSource(path?: string, url?: string) {
  const previewUri =
    url && /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml);base64,/i.test(url)
      ? validateRasterImageDataUri(url)
      : url && /^https:\/\//i.test(url)
        ? url
        : null
  return { path: podHostPath(path || url || ''), previewUri }
}

/** Keep controls outside Text, including links inside emphasis, lists and table cells. */
export function podBlockMedia(block: PodMdBlock): PodMedia[] {
  const found = new Map<string, PodMedia>()
  const visit = (spans: PodMdSpan[]) => {
    for (const span of spans) {
      if (span.type === 'link' && span.target.kind === 'file' && span.target.media) {
        const media = span.target.media
        found.set(media.path, {
          ...media,
          label:
            span.children[0]?.type === 'code'
              ? media.label
              : podSpansText(span.children).trim() || media.label
        })
      }
      if ('children' in span) {
        visit(span.children)
      }
    }
  }
  if ('spans' in block) {
    visit(block.spans)
  }
  if (block.type === 'table') {
    block.head.forEach(visit)
    block.rows.forEach((row) => row.forEach(visit))
  }
  return [...found.values()]
}

export function podHasMedia(block: PodMdBlock): boolean {
  if (block.type === 'quote') {
    return block.blocks.some(podHasMedia)
  }
  if (block.type === 'list') {
    return block.items.some((item) => item.blocks.some(podHasMedia))
  }
  if (block.type === 'code') {
    return /^html?$/i.test(block.lang ?? '')
  }
  return podBlockMedia(block).length > 0
}
