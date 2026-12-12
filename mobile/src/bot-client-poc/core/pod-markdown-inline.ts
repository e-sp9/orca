import {
  nativeChatTextAttachmentParts,
  isChatAttachmentStorePath
} from '../../../../src/shared/native-chat/attachments/native-chat-text-attachment-references'
import { podMediaTarget } from './pod-media'
// A paragraph's inline tokens (markdown-it's) as PodChat's spans.
import type MarkdownIt from 'markdown-it'
import { podLinkTarget } from './pod-markdown-link'
import { podPushText, podSpansText, type PodMdSpan } from './pod-markdown-model'

export type PodMdToken = ReturnType<MarkdownIt['parse']>[number]

// Keep `_` literal beside a path or word character, so a/__tests__/x.ts and snake_case_id stay whole.
const PATH_FLANK = /[\w\\/]/

/** Inline tokens from `start` up to the `close` type, and the index of that closing token. */
export function podSpansOf(
  tokens: readonly PodMdToken[],
  start: number,
  close?: string
): { spans: PodMdSpan[]; next: number } {
  const spans: PodMdSpan[] = []
  let index = start
  while (index < tokens.length && tokens[index]!.type !== close) {
    const token = tokens[index]!
    index += 1
    switch (token.type) {
      case 'text':
        if (close === 'link_close' || !/[/@]/.test(token.content)) {
          podPushText(spans, token.content)
        } else {
          pushMediaText(spans, token.content)
        }
        break
      case 'softbreak':
      case 'hardbreak':
        podPushText(spans, '\n')
        break
      case 'code_inline':
        spans.push({ type: 'code', value: token.content })
        break
      case 'image': {
        const media = podMediaTarget(token.attrGet('src') ?? '', token.content)
        if (media) {
          spans.push({
            type: 'link',
            target: { kind: 'file', media },
            children: [{ type: 'text', value: media.label }]
          })
        } else {
          podPushText(spans, token.content)
        }
        break
      }
      default:
        if (token.nesting === 1) {
          const inner = podSpansOf(tokens, index, token.type.replace(/_open$/, '_close'))
          index = inner.next + 1
          const previous = spans[spans.length - 1]
          const before = previous?.type === 'text' ? previous.value.slice(-1) : ''
          const after = tokens[index]?.type === 'text' ? (tokens[index]?.content[0] ?? '') : ''
          if (token.type === 'link_open') {
            spans.push({
              type: 'link',
              target: podLinkTarget(token.attrGet('href') ?? ''),
              children: inner.spans
            })
          } else if (
            token.markup.startsWith('_') &&
            (PATH_FLANK.test(before) || PATH_FLANK.test(after)) &&
            // Only plain words are a path's own underscores; a link inside is real emphasis.
            inner.spans.every((span) => span.type === 'text')
          ) {
            podPushText(spans, `${token.markup}${podSpansText(inner.spans)}${token.markup}`)
          } else if (token.type === 'strong_open') {
            spans.push({ type: 'strong', children: inner.spans })
          } else if (token.type === 'em_open') {
            spans.push({ type: 'em', children: inner.spans })
          } else if (token.type === 's_open') {
            spans.push({ type: 'del', children: inner.spans })
          } else {
            spans.push(...inner.spans)
          }
        } else if (token.content) {
          podPushText(spans, token.content)
        }
    }
  }
  return { spans, next: index }
}

function pushMediaText(spans: PodMdSpan[], value: string) {
  for (const part of nativeChatTextAttachmentParts(value, true, isChatAttachmentStorePath)) {
    const pieces = part.path
      ? [part.path]
      : part.text.split(
          /(^|[\s(（「])((?:file:\/\/|\/(?!\/)|[A-Za-z]:[\\/])[^\s「」<>]+?\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico|html?)(?=$|[\s.,、。)）」]))/i
        )
    for (const piece of pieces) {
      const media =
        part.path || /^(?:file:|\/|[a-z]:[\\/])/i.test(piece) ? podMediaTarget(piece) : null
      if (media) {
        spans.push({
          type: 'link',
          target: { kind: 'file', media },
          children: [{ type: 'text', value: media.label }]
        })
      } else {
        podPushText(spans, part.path ? part.text : piece)
      }
    }
  }
}
