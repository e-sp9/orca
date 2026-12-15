import { podRead } from './pod-read-options'
import { mediaJa } from '../locales/pod-media-ja'
import { isAgentSessionAttachmentStorePath } from '../../../../src/shared/agent-session/agent-session-attachments'
import { readAttachmentBase64InRanges } from '../../../../src/shared/agent-session/agent-session-attachment-paged-read'
import {
  isRuntimePathAbsolute,
  resolveRuntimePath
} from '../../../../src/shared/file-access/cross-platform-path'
import { filePreviewExtension } from '../../../../src/shared/file-preview/file-preview-kind'
import { IMAGE_FILE_MIME_TYPES } from '../../../../src/shared/file-preview/image-mime-types'
import { buildImageDataUri } from '../../../../src/shared/file-preview/image-data-uri'
import { NATIVE_CHAT_VISUAL_MAX_BYTES } from '../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import {
  composeNativeChatVisualPage,
  readNativeChatVisualImages,
  type NativeChatVisualImageCall
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-image-loading'
import { isNativeChatVisualImageSrc } from '../../../../src/shared/native-chat/visuals/native-chat-visual-images'
import { createMobileChatAttachmentReader } from '../../files/attachments/mobile-chat-attachment-read'
import {
  terminalArtifactTextRead,
  filePreviewTextRead,
  filePreviewImageRead
} from '../../files/preview/mobile-file-preview-operations'
import { decodeCanonicalBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { readHostChatImage } from '../../session/native-chat/visual/mobile-native-chat-image-preview'
import { readMobileNativeChatVisual } from '../../session/native-chat/visual/mobile-native-chat-visual-read'
import type { PodVisualRead, PodVisualSource } from '../core/pod-chat-model'
import { podHostPath, podMediaTarget } from '../core/pod-media'
import { podReadAgainIfSwitched } from '../core/pod-read-recovery'
import { type PodMediaContext as Context, withWorkspace, resolveFile } from './pod-media-workspace'
import { attachmentImage, readChatImage, visualImage } from './pod-visual-image-operation'

const missingImage = { ok: false as const, error: 'not_found' as const }
const refused = { kind: 'unavailable', reason: 'refused' } as const
const large = { kind: 'unavailable', reason: 'too-large' } as const
const unreachable = { kind: 'unavailable', reason: 'unreachable' } as const

async function readHtml(ctx: Context, source: PodVisualSource) {
  if (source.kind === 'code') {
    return { html: source.html, path: null }
  }
  const { path } = source
  if (!/\.html?$/i.test(path)) {
    return refused
  }
  if (isAgentSessionAttachmentStorePath(path)) {
    const read = createMobileChatAttachmentReader(ctx.client)
    const base64 = await readAttachmentBase64InRanges(
      (request) => read(request, ctx.signal),
      path,
      NATIVE_CHAT_VISUAL_MAX_BYTES
    ).catch(() => undefined)
    if (base64 === undefined) {
      return ctx.signal.aborted || ctx.client.getState() !== 'connected'
        ? unreachable
        : ({ kind: 'unavailable', reason: 'attachment' } as const)
    }
    if (base64 === null) {
      return large
    }
    const bytes = decodeCanonicalBase64Bytes(base64)
    return bytes ? { html: new TextDecoder().decode(bytes), path } : refused
  }
  if (!ctx.workspaceId) {
    return ctx.client.getState() === 'connected'
      ? ({ kind: 'unavailable', reason: 'no-workspace' } as const)
      : unreachable
  }
  const file = await resolveFile(ctx, path)
  if (!file || !/\.html?$/i.test(file.path)) {
    return refused
  }
  const result =
    file.kind === 'workspace'
      ? filePreviewTextRead.interpret(
          await podRead(ctx.client, ctx.signal, (options) =>
            filePreviewTextRead.request(ctx.client, file.params, options)
          )
        )
      : terminalArtifactTextRead.interpret(
          await podRead(ctx.client, ctx.signal, (options) =>
            terminalArtifactTextRead.request(ctx.client, file.params, options)
          )
        )
  if (!result.accepted || result.value.isBinary) {
    return refused
  }
  return result.value.truncated ? large : { html: result.value.content, path: file.path }
}

async function workspaceImage(ctx: Context, path: string) {
  const file = await resolveFile(ctx, path)
  // Never upgrade an automatic image load to an unrestricted absolute-file grant.
  if (file?.kind !== 'workspace' || podMediaTarget(file.path)?.kind !== 'image') {
    return null
  }
  const result = filePreviewImageRead.interpret(
    await podRead(ctx.client, ctx.signal, (options) =>
      filePreviewImageRead.request(ctx.client, file.params, options)
    )
  )
  return result.accepted && result.value.isImage && result.value.content
    ? buildImageDataUri(result.value.mimeType, result.value.content)
    : null
}

async function homeImagePath(ctx: Context, path: string) {
  const file = await resolveFile(ctx, path)
  return file && isRuntimePathAbsolute(file.path) && podMediaTarget(file.path)?.kind === 'image'
    ? file.path
    : null
}

function pageImage(ctx: Context, base: string | null, single?: string): NativeChatVisualImageCall {
  return async ({ src, ...range }) => {
    if (ctx.signal.aborted) {
      return 'unreachable'
    }
    const local = single ?? podHostPath(src)
    const path = local?.startsWith('~/') ? await homeImagePath(ctx, local).catch(() => null) : local
    if (!path) {
      return missingImage
    }
    const absolute = base && !isRuntimePathAbsolute(path) ? resolveRuntimePath(base, path) : path
    const stored = isAgentSessionAttachmentStorePath(absolute)
    if (ctx.chatId && !stored && isNativeChatVisualImageSrc(absolute)) {
      const result = await podRead(ctx.client, ctx.signal, (options) =>
        visualImage.request(ctx.client, { sessionId: ctx.chatId, src: absolute, ...range }, options)
      )
        .then((reply) => visualImage.interpret(reply))
        .catch(() => null)
      if (result?.ok || range.offset || result?.error === 'too_large') {
        return result ?? 'unreachable'
      }
    }
    if (ctx.signal.aborted || range.offset) {
      return 'unreachable'
    }
    const direct =
      stored || (!single && ctx.workspaceId && isRuntimePathAbsolute(absolute))
        ? await readHostChatImage(
            { client: ctx.client, worktreeId: ctx.workspaceId ?? '' },
            absolute,
            ctx.signal
          )
        : null
    const uri = direct ?? (stored ? null : await workspaceImage(ctx, absolute).catch(() => null))
    const parts = uri && /^data:(image\/[\w.+-]+);base64,([a-z0-9+/]+={0,2})$/i.exec(uri)
    if (!parts) {
      return missingImage
    }
    const base64 = parts[2]!
    const sizeBytes =
      (base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
    return { ok: true, revision: 'uncached', mimeType: parts[1]!, base64, offset: 0, sizeBytes }
  }
}

// Explicit retries bypass the immutable thumbnail cache, including for multi-part attachments.
async function refreshAttachment(ctx: Context, path: string) {
  const reply = await podRead(ctx.client, ctx.signal, (options) =>
    attachmentImage.request(ctx.client, { path }, options)
  )
  if (reply.ok || reply.error.message !== 'file_too_large') {
    const image = attachmentImage.interpret(reply)
    return image?.isImage && image.content ? buildImageDataUri(image.mimeType, image.content) : null
  }
  const read = createMobileChatAttachmentReader(ctx.client)
  const bytes = await readAttachmentBase64InRanges(
    (request) => read(request, ctx.signal),
    path,
    10 * 1024 * 1024
  )
  return bytes ? buildImageDataUri(IMAGE_FILE_MIME_TYPES[filePreviewExtension(path)], bytes) : null
}

async function readImage(ctx: Context, path: string, refresh?: boolean) {
  if (ctx.signal.aborted) {
    return null
  }
  if (refresh && isAgentSessionAttachmentStorePath(path)) {
    return refreshAttachment(ctx, path)
  }
  if (path.startsWith('~/')) {
    const expanded = await homeImagePath(ctx, path)
    if (!expanded) {
      return null
    }
    path = expanded
  }
  const uri = isAgentSessionAttachmentStorePath(path)
    ? await readHostChatImage(
        { client: ctx.client, worktreeId: ctx.workspaceId ?? '' },
        path,
        ctx.signal
      )
    : await readChatImage(ctx, path).catch(() => null)
  if (uri || ctx.signal.aborted || isAgentSessionAttachmentStorePath(path)) {
    return uri
  }
  // A single preview may exceed the reply budget. Use the same paged image reader as a visual.
  const images = await readNativeChatVisualImages({
    html: '<img src="preview.png">',
    call: pageImage(ctx, null, path),
    previous: () => undefined,
    wanted: () => !ctx.signal.aborted
  })
  const image = images !== 'abandoned' && images.reads.get('preview.png')
  return image && image.ok ? image.uri : null
}

async function readDocument(
  ctx: Context & { chatId: string },
  file: string,
  source?: PodVisualSource
): Promise<PodVisualRead> {
  if (ctx.signal.aborted) {
    return unreachable
  }
  if (!source) {
    const read = await readMobileNativeChatVisual(
      { client: ctx.client, sessionId: ctx.chatId },
      file,
      ctx.signal
    )
    return read.kind === 'ready'
      ? { kind: 'ready', html: read.html, hasLocalImages: read.hasLocalImages }
      : { kind: 'unavailable', reason: read.kind }
  }
  if (source.kind === 'file' && !isAgentSessionAttachmentStorePath(source.path)) {
    ctx = await withWorkspace(ctx)
  }
  const page = await readHtml(ctx, source)
  if (page.kind === 'unavailable') {
    return page
  }
  if (ctx.signal.aborted || !page.html.trim()) {
    return refused
  }
  if (new TextEncoder().encode(page.html).length > NATIVE_CHAT_VISUAL_MAX_BYTES) {
    return large
  }
  const base = page.path?.replace(/[^/\\]+$/, '') ?? null
  const images = await readNativeChatVisualImages({
    html: page.html,
    call: pageImage(ctx, base),
    previous: () => undefined,
    wanted: () => !ctx.signal.aborted
  })
  if (images === 'abandoned' || ctx.signal.aborted) {
    return unreachable
  }
  return {
    kind: 'ready',
    hasLocalImages: images.reads.size > 0,
    html: composeNativeChatVisualPage(page.html, images, mediaJa.imageFailure)
  }
}

export function createPodMediaReader(client: RpcClient, delaysMs?: readonly number[]) {
  const epoch = () => client.getGeneration?.()
  return {
    readImage(
      path: string,
      workspaceId: string | null,
      signal = new AbortController().signal,
      chatId?: string,
      refresh?: boolean
    ) {
      const local = /^file:/i.test(path) ? podHostPath(path) : path
      if (!local) {
        return Promise.resolve(null)
      }
      return podReadAgainIfSwitched(
        () => {
          const ctx = { client, workspaceId, signal, chatId }
          const target = isAgentSessionAttachmentStorePath(local)
            ? Promise.resolve(ctx)
            : withWorkspace(ctx)
          return target
            .catch(() => ctx)
            .then((resolved) => readImage(resolved, local, refresh))
            .catch(() => null)
        },
        { missed: (uri) => !uri, epoch, signal, delaysMs }
      )
    },
    readVisual(
      chatId: string,
      file: string,
      signal = new AbortController().signal,
      source?: PodVisualSource,
      workspaceId: string | null = null
    ) {
      return podReadAgainIfSwitched(
        () =>
          readDocument({ client, chatId, signal, workspaceId }, file, source).catch(
            () => unreachable
          ),
        { missed: (read) => read.kind === 'unavailable', epoch, signal, delaysMs }
      )
    }
  }
}
