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
      '\x60cat /a/ignored.png\x60'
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
  it('keeps code styling while recognizing media, Japanese suffixes and paths with spaces', () => {
    const blocks = podParseMarkdown(
      [
        'プレビュー: \x60/Users/me/.orca/bots/podchat/files/x/preview.png\x60',
        '\x60~/My Docs/report.html\x60 \x60file:///tmp/test.png\x60',
        '/Users/me/a.pngを作りました。 /Users/me/b.html確認 /Users/me/c.gifファイル',
        '![案](/Users/me/My Docs/a.png) [資料](~/My Docs/report 2.html)',
        '~/Library/Application Support/chat/資料.htmlです',
        'file:///Users/me/My%20Docs/写真.pngを表示',
        '\x60echo /a.png\x60 \x60https://example.com/a.png\x60 /a.png.bak /b.htmlx',
        '\x60\x60\x60sh\n/tmp/literal.png\n\x60\x60\x60'
      ].join('\n\n')
    )
    expect(blocks[0]).toMatchObject({
      spans: [
        { type: 'text' },
        { type: 'link', target: { kind: 'file' }, children: [{ type: 'code' }] }
      ]
    })
    expect(blocks.flatMap(podBlockMedia).map(({ path }) => path)).toEqual([
      '/Users/me/.orca/bots/podchat/files/x/preview.png',
      '~/My Docs/report.html',
      '/tmp/test.png',
      '/Users/me/a.png',
      '/Users/me/b.html',
      '/Users/me/c.gif',
      '/Users/me/My Docs/a.png',
      '~/My Docs/report 2.html',
      '~/Library/Application Support/chat/資料.html',
      '/Users/me/My Docs/写真.png'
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
