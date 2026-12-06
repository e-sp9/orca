import { describe, expect, it } from 'vitest'
import { buildNativeChatVisualDocument } from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import {
  POD_VISUAL_DOCUMENT_URL,
  podVisualDocumentForWebView,
  podVisualFrameAllows
} from './pod-visual-navigation'

describe('the HTML document viewer', () => {
  it('loads its own document on about:blank, and its in-page anchors', () => {
    expect(POD_VISUAL_DOCUMENT_URL).toBe('about:blank')
    expect(podVisualFrameAllows('about:blank')).toBe(true)
    const html = podVisualDocumentForWebView(
      buildNativeChatVisualDocument({
        html: '<a href="#節">節</a><h2 id="節">節</h2>',
        channel: 'test',
        theme: { colorScheme: 'light', tokens: {} }
      })
    )
    const base = html.match(/<base href="([^"]+)">/)?.[1]
    expect(base).toBe(POD_VISUAL_DOCUMENT_URL)
    expect(podVisualFrameAllows(new URL('#節', base).href)).toBe(true)
  })

  it('refuses every way out of the document instead of handing it to the OS', () => {
    for (const url of [
      'https://example.com/',
      'http://192.168.0.10:6768/pair',
      'HTTPS://EXAMPLE.COM',
      'about:srcdoc#top',
      'about:srcdoc',
      'about:blank?query#top',
      'about:srcdoc?query#top',
      'about:blankx',
      'about:blank.evil.example',
      'about:config',
      'data:text/html,<script>alert(1)</script>',
      'javascript:alert(1)',
      'file:///etc/hosts',
      'blob:https://example.com/1',
      'intent://scan/#Intent;scheme=zxing;end',
      'mailto:someone@example.com',
      'tel:+810000000000',
      'sms:123',
      'market://details?id=x',
      'itms-apps://apps.apple.com/app/id1',
      'orca://pair?code=abc',
      'podchat://podchat?demo=1',
      '',
      ' about:blank'
    ]) {
      expect(podVisualFrameAllows(url)).toBe(false)
    }
  })
})
