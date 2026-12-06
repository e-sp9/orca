import { describe, expect, it } from 'vitest'
import { POD_MARKDOWN_MAX_CHARS, podParseMarkdown } from './pod-markdown'
import {
  podCloseStreamingTail,
  podFitTableColumns,
  podInlineSpans,
  podMarkdownIsWide,
  podTableColumnWidths,
  podWithCaret
} from './pod-markdown-layout'
import type { PodMdBlock, PodMdSpan } from './pod-markdown-model'

/** Every span's text with its marks drawn as tags, e.g. `今回は<b>表示</b>です`. */
function marked(spans: readonly PodMdSpan[]): string {
  return spans
    .map((span) => {
      switch (span.type) {
        case 'text':
          return span.value
        case 'code':
          return `<code>${span.value}</code>`
        case 'caret':
          return '<caret>'
        case 'link':
          return `<${span.target.kind}>${marked(span.children)}</${span.target.kind}>`
        default:
          return `<${span.type}>${marked(span.children)}</${span.type}>`
      }
    })
    .join('')
}

function list(block: PodMdBlock | undefined): Extract<PodMdBlock, { type: 'list' }> {
  if (block?.type !== 'list') {
    throw new Error(`expected a list, got ${block?.type}`)
  }
  return block
}

describe('streaming', () => {
  it('closes the open marks of the last paragraph only', () => {
    expect(podCloseStreamingTail('前の段落 * ひとつ\n\n**太字')).toBe(
      '前の段落 * ひとつ\n\n**太字**'
    )
    expect(podCloseStreamingTail('`code')).toBe('`code`')
    expect(podCloseStreamingTail('```ts\nconst a = 1')).toBe('```ts\nconst a = 1')
    expect(podCloseStreamingTail('閉じている **太字**')).toBe('閉じている **太字**')
  })

  it('skips completion outside the streaming budget and preserves partial HTML-like text', () => {
    const sources = [
      `${'x'.repeat(40_000)}\n\n**open`,
      `**${'x'.repeat(4_100)}`,
      '<tag'.repeat(15_000),
      '<tag'.repeat(800)
    ]
    const started = performance.now()
    for (const source of sources) {
      expect(podCloseStreamingTail(source)).toBe(source)
    }
    expect(performance.now() - started).toBeLessThan(1_000)
  })

  it('skips completion when closing the tail would exceed the Markdown character budget', () => {
    const tail = '\n\n**open'
    const fits = 'x'.repeat(POD_MARKDOWN_MAX_CHARS - tail.length - 2) + tail
    const overflows = 'x' + fits
    expect(podCloseStreamingTail(fits)).toBe(fits + '**')
    expect(podCloseStreamingTail(overflows)).toBe(overflows)
  })

  it('puts the caret after the last words, inside a trailing list or quote', () => {
    const withCaret = podWithCaret(podParseMarkdown('- 一\n- 二'))
    const items = list(withCaret[0]).items
    expect(items[1]?.blocks[0]?.type === 'paragraph' && marked(items[1].blocks[0].spans)).toBe(
      '二<caret>'
    )
    expect(podWithCaret(podParseMarkdown('```\na\n```')).map((block) => block.type)).toEqual([
      'code',
      'paragraph'
    ])
    expect(podWithCaret([])).toEqual([{ type: 'paragraph', spans: [{ type: 'caret' }] }])
  })
})

describe('layout helpers', () => {
  it('knows when a reply holds a block that scrolls sideways', () => {
    expect(podMarkdownIsWide(podParseMarkdown('ただの文'))).toBe(false)
    expect(podMarkdownIsWide(podParseMarkdown('- 項目\n\n  ```\n  code\n  ```'))).toBe(true)
    expect(podMarkdownIsWide(podParseMarkdown('| a |\n| - |\n| b |'))).toBe(true)
  })

  it('sizes table columns to their widest cell within bounds', () => {
    const widths = podTableColumnWidths([
      ['項目', 'x'],
      ['吹き出しの余白', 'y'],
      ['a'.repeat(200), 'z']
    ])
    expect(widths[1]).toBe(64)
    expect(widths[0]).toBe(240)
    expect(podTableColumnWidths([['本文', '16']])[0]).toBe(64)
  })

  it('spreads a table that fits over the room', () => {
    expect(podFitTableColumns([100, 50], 302)).toEqual([200, 100])
    expect(podFitTableColumns([100, 50, 70], 301)).toEqual([135, 67, 97])
  })

  it('shrinks the wider columns of a table a little too wide, never under the minimum', () => {
    expect(podFitTableColumns([200, 200], 300)).toEqual([149, 149])
    const fitted = podFitTableColumns([126, 155, 155], 292)
    expect(fitted.reduce((total, width) => total + width, 0)).toBe(290)
    expect(Math.min(...fitted)).toBeGreaterThanOrEqual(64)
  })

  it('leaves a table much wider than the room, or not yet measured, to scroll', () => {
    expect(podFitTableColumns([64, 64, 64, 300], 200)).toEqual([64, 64, 64, 300])
    expect(podFitTableColumns([120], 0)).toEqual([120])
  })
})

describe('podInlineSpans', () => {
  it("runs a card's text into one run, lines where blocks were", () => {
    expect(
      marked(podInlineSpans(podParseMarkdown('次に**どの確認**から？\n\n- 一\n- 二\n\n3. `三`')))
    ).toBe('次に<strong>どの確認</strong>から？\n・一\n・二\n3. <code>三</code>')
    expect(marked(podInlineSpans(podParseMarkdown('[手順](item:9) を `参照`')))).toBe(
      '<item>手順</item> を <code>参照</code>'
    )
  })
})
