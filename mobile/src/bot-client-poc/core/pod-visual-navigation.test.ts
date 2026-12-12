import { describe, expect, it } from 'vitest'
import {
  podImageDocument,
  podVisualDocument,
  podVisualEscaped,
  podVisualFrameAllows
} from './pod-visual-navigation'

describe('the HTML document viewer', () => {
  it('contains author markup in the opaque frame, seals host images and keeps the theme', () => {
    const html = '<script>parent.location="https://example.com/"</script>'
    const page = (hasLocalImages: boolean) =>
      podVisualDocument({ kind: 'ready', html, hasLocalImages }, 'dark', 'channel', 'token')
    expect(page(true)).toContain("frame.setAttribute('sandbox', 'allow-scripts')")
    expect(page(true)).not.toContain(html)
    expect(page(true)).toContain('position:absolute;inset:0;height:100%;')
    expect(page(true)).not.toContain('height:100vh;')
    expect(page(true)).toContain("script-src 'none'")
    expect(page(true)).toContain('color-scheme:dark')
    expect(page(true)).toContain('--chart-5:')
    expect(page(false)).not.toContain("script-src 'none'")
    expect(page(false)).toContain("connect-src 'none'")
    expect(podImageDocument('data:image/svg+xml;base64,AA==" onload="alert(1)')).toBeNull()
    expect(podVisualFrameAllows('about:blank')).toBe(true)
    expect(podVisualFrameAllows('about:srcdoc#top')).toBe(true)
  })

  it('only accepts a frame removal from the current trusted wrapper', () => {
    expect(podVisualEscaped('{"token":"a","kind":"escaped"}', 'a')).toBe(true)
    expect(podVisualEscaped('{"token":"a","kind":"escaped"}', 'b')).toBe(false)
    expect(podVisualEscaped('{"token":"a","kind":"frame","data":{"kind":"escaped"}}', 'a')).toBe(
      false
    )
    expect(podVisualEscaped('not json', 'a')).toBe(false)
  })
  it('refuses every way out of the document instead of handing it to the OS', () => {
    for (const url of [
      'https://example.com/',
      'http://192.168.0.10:6768/pair',
      'HTTPS://EXAMPLE.COM',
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
