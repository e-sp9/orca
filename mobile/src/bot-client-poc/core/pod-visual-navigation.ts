import { mediaJa } from '../locales/pod-media-ja'
import {
  buildNativeChatVisualDocument,
  nativeChatVisualGuestTheme,
  nativeChatVisualIsolatedCsp
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import { buildMobileNativeChatVisualHostDocument } from '../../session/native-chat/visual/mobile-native-chat-visual-host-document'
import { mobileNativeChatVisualTheme } from '../../session/native-chat/visual/mobile-native-chat-visual-theme'
import type { PodVisualRead } from './pod-chat-model'

export const POD_VISUAL_DOCUMENT_URL = 'about:blank'

export function podVisualFrameAllows(url: string): boolean {
  return /^(?:about:blank|about:srcdoc)(?:#.*)?$/.test(url)
}

export function podVisualEscaped(data: string, token: string): boolean {
  try {
    const message: unknown = JSON.parse(data)
    return (
      !!message &&
      typeof message === 'object' &&
      'token' in message &&
      message.token === token &&
      'kind' in message &&
      message.kind === 'escaped'
    )
  } catch {
    return false
  }
}

export function podVisualDocument(
  read: Extract<PodVisualRead, { kind: 'ready' }>,
  mode: 'light' | 'dark',
  channel: string,
  token: string
) {
  const theme = mobileNativeChatVisualTheme(mode)
  // No bootstrap or random nonce is needed for a static, full-sheet document on Hermes.
  const visualDocument =
    read.hasLocalImages === false
      ? buildNativeChatVisualDocument({
          html: read.html,
          theme,
          channel,
          allowExternalOrigins: true
        })
      : `<!doctype html><html class="${mode}"><head><meta charset="utf-8"><base href="about:srcdoc">
<meta http-equiv="Content-Security-Policy" content="${nativeChatVisualIsolatedCsp()}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${nativeChatVisualGuestTheme(theme).css}img{max-width:100%;height:auto}</style></head>${read.html}`
  return buildMobileNativeChatVisualHostDocument({
    visualDocument,
    channel,
    token,
    title: mediaJa.documentName,
    mode: 'fullscreen'
  }).replace('height:100vh;', 'position:absolute;inset:0;height:100%;')
}

export function podImageDocument(uri: string): string | null {
  if (
    !/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon);base64,[a-z0-9+/]+={0,2}$/i.test(
      uri
    )
  ) {
    return null
  }
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=6, user-scalable=yes">
<style>html,body,img{width:100%;height:100%;margin:0;display:block;object-fit:contain}</style></head><body><img src="${uri}" alt="画像を表示できません"></body></html>`
}
