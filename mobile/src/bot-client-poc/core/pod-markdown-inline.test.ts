import { describe, expect, it } from 'vitest'
import { podParseMarkdown } from './pod-markdown'
import type { PodMdSpan } from './pod-markdown-model'

function spansOf(source: string): PodMdSpan[] {
  const [block] = podParseMarkdown(source)
  if (block?.type !== 'paragraph') {
    throw new Error(`expected a paragraph, got ${block?.type}`)
  }
  return block.spans
}

describe('emphasis right before a path character', () => {
  it('keeps both the emphasis and the link inside it when a slash follows', () => {
    expect(spansOf('__設定の[手順](https://example.com/)__/次へ')).toEqual([
      {
        type: 'strong',
        children: [
          { type: 'text', value: '設定の' },
          {
            type: 'link',
            target: { kind: 'web', url: 'https://example.com/' },
            children: [{ type: 'text', value: '手順' }]
          }
        ]
      },
      { type: 'text', value: '/次へ' }
    ])
  })

  it('keeps a link inside single-underscore emphasis after a slash', () => {
    const spans = spansOf('詳細/_[手順](https://example.com/a)_ を見る')
    expect(spans[1]).toMatchObject({ type: 'em', children: [{ type: 'link' }] })
  })

  it('still writes the underscores of a plain path as they are', () => {
    expect(spansOf('src/__tests__/a.ts を見る')).toEqual([
      { type: 'text', value: 'src/__tests__/a.ts を見る' }
    ])
    expect(spansOf('__tests__/a.ts')).toEqual([{ type: 'text', value: '__tests__/a.ts' }])
  })
})
