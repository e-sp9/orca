import { describe, expect, it } from 'vitest'
import { podLinkTarget } from './pod-markdown-link'

describe('podLinkTarget', () => {
  it.each([
    ['https://example.com/a', { kind: 'web', url: 'https://example.com/a' }],
    ['http://localhost:8080', { kind: 'web', url: 'http://localhost:8080' }],
    ['http://[::1]:8080', { kind: 'web', url: 'http://[::1]:8080' }],
    ['HTTP://example.com', { kind: 'web', url: 'HTTP://example.com' }],
    ['mailto:someone@example.com', { kind: 'web', url: 'mailto:someone@example.com' }],
    ['item:261', { kind: 'item', number: 261 }],
    ['file:///Users/demo/report.md', { kind: 'file' }],
    ['/Users/demo/report.md', { kind: 'file' }],
    ['./notes/a.md', { kind: 'file' }],
    ['#orca-native-chat-file=a.md', { kind: 'file' }]
  ])('%s', (href, expected) => {
    expect(podLinkTarget(href)).toEqual(expected)
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    '\u0001javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox',
    'intent://scan#Intent;scheme=zxing;end',
    'orca://bots/1',
    'podchat://podchat?demo=1',
    'tel:0000',
    'sms:0000',
    'https:example.com',
    'https:/example.com',
    'https://exa mple.com',
    'https://example.com ',
    ' https://example.com',
    'https://example.com/a\u200Bb',
    'https://example.com/a\u200Cb',
    'https://example.com/a\u200Db',
    'https://example.com/a\uFEFFb',
    'https://example.com/a\u3000b',
    'https://example.com\\path',
    'https://?x',
    'https://#x',
    'https://',
    'https:///path',
    'https://-example.com',
    'https://example..com',
    'https://[1:::2]',
    'https://example.com:65536',
    'mailto:',
    'mailto:?subject=a',
    'mailto:someone',
    'mailto:@example.com',
    'mailto:someone@',
    'item:0',
    'item:abc',
    '',
    'relative-word'
  ])('never opens %j', (href) => {
    expect(podLinkTarget(href).kind).not.toBe('web')
    expect(podLinkTarget(href).kind).not.toBe('item')
  })
})
