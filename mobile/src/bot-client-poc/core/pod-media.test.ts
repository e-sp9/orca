import { describe, it, expect } from 'vitest'
import { podParseMarkdown } from './pod-markdown'
import { podBlockMedia, podImageSource, podMediaTarget } from './pod-media'

describe('media links stay on the paired host', () => {
  it('recovers Markdown links, images and attachment references while leaving literal code alone', () => {
    const text = [
      '![案 A](/a/shot.png) [画像](file:///a/chart.svg) ![案 B](file:///a/b%20c.webp)',
      '[比較](file:///a/details.html) [詳細](<file:///a/plan b.html>)',
      '@"/host/agent-session-attachments/00000000-0000-4000-8000-000000000001/案 B.html"',
      '確認 /a/plain.jpg と file:///tmp/count.gif',
      '\x60/a/ignored.png\x60'
    ].join('\n\n')
    expect(
      podParseMarkdown(text)
        .flatMap(podBlockMedia)
        .map((media) => media.path)
    ).toEqual([
      '/a/shot.png',
      '/a/chart.svg',
      '/a/b c.webp',
      '/a/details.html',
      '/a/plan b.html',
      '/host/agent-session-attachments/00000000-0000-4000-8000-000000000001/案 B.html',
      '/a/plain.jpg',
      '/tmp/count.gif'
    ])
  })
  it('never treats host file URLs as phone image sources or remote authorities as paths', () => {
    expect(podImageSource(undefined, 'file:///a/shot.png')).toEqual({
      path: '/a/shot.png',
      previewUri: null
    })
    expect(podMediaTarget('file:///C:/demo/shot.png')?.path).toBe('C:/demo/shot.png')
    for (const bad of [
      'file://elsewhere/a.png',
      '//elsewhere/a.png',
      'file:///%2fhost/a.png',
      'https://example.com/a.png',
      'javascript:abc.png',
      '/a/%00.png'
    ]) {
      expect(podMediaTarget(bad)).toBeNull()
    }
  })
})
