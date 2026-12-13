import MarkdownIt from 'markdown-it'
import { describe, expect, it, vi } from 'vitest'
import { POD_MARKDOWN_MAX_CHARS, POD_MARKDOWN_MAX_DEPTH, podParseMarkdown } from './pod-markdown'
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

function paragraph(source: string): string {
  const [block] = podParseMarkdown(source)
  expect(block?.type).toBe('paragraph')
  return block?.type === 'paragraph' ? marked(block.spans) : ''
}

function list(block: PodMdBlock | undefined): Extract<PodMdBlock, { type: 'list' }> {
  if (block?.type !== 'list') {
    throw new Error(`expected a list, got ${block?.type}`)
  }
  return block
}

describe('podParseMarkdown: Japanese emphasis', () => {
  it.each([
    ['テスト**強調**です', 'テスト<strong>強調</strong>です'],
    ['**「鍵括弧」**のように', '<strong>「鍵括弧」</strong>のように'],
    ['配色は**（Light / Dark 両方）**で確認', '配色は<strong>（Light / Dark 両方）</strong>で確認'],
    ['**UI 最適化**の報告', '<strong>UI 最適化</strong>の報告'],
    ['今回は __表示__ です', '今回は <strong>表示</strong> です'],
    ['これは*斜体*と _斜体_ です', 'これは<em>斜体</em>と <em>斜体</em> です'],
    ['~~古い処理~~は削除済み', '<del>古い処理</del>は削除済み'],
    ['**読みやすさ。** 本文', '<strong>読みやすさ。</strong> 本文']
  ])('%s', (source, expected) => {
    expect(paragraph(source)).toBe(expected)
  })

  it('leaves no raw ** in any of the Japanese forms', () => {
    const source =
      'テスト**強調**です。**「鍵括弧」**と**（補足）**と**UI 最適化**の報告。**記号の整形**：説明'
    expect(paragraph(source)).not.toContain('**')
  })
})

describe('podParseMarkdown: underscores stay literal where they are not emphasis', () => {
  it('keeps snake_case and a URL with underscores whole', () => {
    expect(paragraph('ID は snake_case_id です')).toBe('ID は snake_case_id です')
    expect(paragraph('see https://example.com/foo_bar_baz now')).toBe(
      'see <web>https://example.com/foo_bar_baz</web> now'
    )
    expect(paragraph('参考 https://example.com/docs/foo_bar_baz の資料')).toBe(
      '参考 <web>https://example.com/docs/foo_bar_baz</web> の資料'
    )
  })

  it('keeps underscores inside a word, Japanese included, as written', () => {
    expect(paragraph('今回は__表示__です')).toBe('今回は__表示__です')
  })

  it('keeps underscores beside path characters', () => {
    expect(paragraph('src/__tests__/a.ts を見る')).toBe('src/__tests__/a.ts を見る')
    expect(paragraph('値は_a_b_です')).not.toContain('<em>')
  })

  it('ends a bare URL at Japanese punctuation', () => {
    expect(paragraph('資料（https://example.com/a）。次へ')).toBe(
      '資料（<web>https://example.com/a</web>）。次へ'
    )
  })

  it('does not turn file names into web links', () => {
    expect(paragraph('README.md と report.md を更新')).toBe('README.md と report.md を更新')
  })
})

describe('podParseMarkdown: blocks', () => {
  it('preserves all six Markdown heading levels', () => {
    const blocks = podParseMarkdown('# 一\n## 二\n### 三\n#### 四\n##### 五\n###### 六')
    expect(blocks.map((block) => (block.type === 'heading' ? block.level : block.type))).toEqual([
      1, 2, 3, 4, 5, 6
    ])
  })

  it('splits paragraphs on blank lines and keeps single newlines as line breaks', () => {
    const blocks = podParseMarkdown('一行目\n二行目\n\n次の段落')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.type === 'paragraph' && marked(blocks[0].spans)).toBe('一行目\n二行目')
  })

  it('reads a numbered list with bold leads and its start number', () => {
    const blocks = podParseMarkdown('1. **要点.** 説明\n2. **要点**：説明\n\n途中の段落\n\n5. 五番')
    const first = list(blocks[0])
    expect(first.ordered).toBe(true)
    expect(first.start).toBe(1)
    expect(
      first.items.map(
        (item) => item.blocks[0]?.type === 'paragraph' && marked(item.blocks[0].spans)
      )
    ).toEqual(['<strong>要点.</strong> 説明', '<strong>要点</strong>：説明'])
    expect(list(blocks[2]).start).toBe(5)
  })

  it.each([
    ['0. ゼロ番から開始\n1. 次の手順', 0],
    ['1. 一番\n2. 二番', 1],
    ['5. 五番\n6. 六番', 5]
  ])('reads two items starting at %j', (source, start) => {
    const ordered = list(podParseMarkdown(source)[0])
    expect(ordered).toMatchObject({ ordered: true, start })
    expect(ordered.items).toHaveLength(2)
  })

  it.each(['invalid', '-1', '1.5', ''])('uses 1 for an invalid start attribute %j', (start) => {
    const tokens = new MarkdownIt().parse('1. 一番', {})
    const opening = tokens.find((token) => token.type === 'ordered_list_open')
    if (!opening) {
      throw new Error('expected an ordered list token')
    }
    opening.attrSet('start', start)
    const parse = vi.spyOn(MarkdownIt.prototype, 'parse').mockReturnValueOnce(tokens)
    const [block] = podParseMarkdown('1. 一番')
    parse.mockRestore()
    expect(list(block).start).toBe(1)
  })

  it('nests bullet lists three deep with any marker', () => {
    const blocks = podParseMarkdown('- 一\n  * 二\n    + 三\n- 四')
    const outer = list(blocks[0])
    expect(outer.ordered).toBe(false)
    expect(outer.items).toHaveLength(2)
    const second = list(outer.items[0]?.blocks[1])
    const third = list(second.items[0]?.blocks[1])
    expect(third.items[0]?.blocks[0]?.type).toBe('paragraph')
  })

  it('reads task boxes and drops their marks', () => {
    const items = list(podParseMarkdown('- [x] 済み\n- [ ] 未完\n- [X] 確認済み\n- 普通')[0]).items
    expect(items.map((item) => item.checked)).toEqual([true, false, true, null])
    expect(items[0]?.blocks[0]?.type === 'paragraph' && marked(items[0].blocks[0].spans)).toBe(
      '済み'
    )
  })

  it.each([
    [String.raw`\[x] 文字どおりの例`, '[x] 文字どおりの例'],
    [String.raw`\[ ] 未完了の書き方`, '[ ] 未完了の書き方'],
    [String.raw`[x\]`, '[x]'],
    [String.raw`\[X\] 両方の括弧`, '[X] 両方の括弧']
  ])('keeps the escaped marker in %s as text', (source, expected) => {
    expect(list(podParseMarkdown(`- ${source}`)[0]).items).toEqual([
      { checked: null, blocks: [{ type: 'paragraph', spans: [{ type: 'text', value: expected }] }] }
    ])
  })

  it('reads only unescaped task marks in a quoted ordered list', () => {
    const [quote] = podParseMarkdown(
      ['> 1. [ ] 未完', String.raw`> 2. \[ ] 例`, '> 3. [X] 完了'].join('\n')
    )
    const items = list(quote?.type === 'quote' ? quote.blocks[0] : undefined).items
    expect(items).toEqual([
      { checked: false, blocks: [{ type: 'paragraph', spans: [{ type: 'text', value: '未完' }] }] },
      {
        checked: null,
        blocks: [{ type: 'paragraph', spans: [{ type: 'text', value: '[ ] 例' }] }]
      },
      { checked: true, blocks: [{ type: 'paragraph', spans: [{ type: 'text', value: '完了' }] }] }
    ])
  })

  it('keeps a fenced block with its language, and an unclosed fence reads to the end', () => {
    expect(podParseMarkdown('```ts\nconst a = 1\n```')).toEqual([
      { type: 'code', lang: 'ts', value: 'const a = 1' }
    ])
    expect(podParseMarkdown('前\n\n```\nopen\nstill')).toEqual([
      { type: 'paragraph', spans: [{ type: 'text', value: '前' }] },
      { type: 'code', lang: null, value: 'open\nstill' }
    ])
  })

  it('reads quotes, rules and inline code', () => {
    const blocks = podParseMarkdown('> 補足\n> 二行目\n\n---\n\n`pnpm test` を実行')
    expect(blocks.map((block) => block.type)).toEqual(['quote', 'rule', 'paragraph'])
    expect(blocks[2]?.type === 'paragraph' && marked(blocks[2].spans)).toBe(
      '<code>pnpm test</code> を実行'
    )
    for (const rule of ['***', '___']) {
      expect(podParseMarkdown(`前\n\n${rule}\n\n後`)[1]?.type).toBe('rule')
    }
  })

  it('reads a GFM table with its alignment and inline marks', () => {
    const [table] = podParseMarkdown(
      '| 項目 | 値 |\n| :--- | ---: |\n| **本文** | `16px` |\n| 余白 | 12 |'
    )
    expect(table?.type).toBe('table')
    if (table?.type !== 'table') {
      return
    }
    expect(table.align).toEqual(['left', 'right'])
    expect(table.head.map(marked)).toEqual(['項目', '値'])
    expect(table.rows.map((row) => row.map(marked))).toEqual([
      ['<strong>本文</strong>', '<code>16px</code>'],
      ['余白', '12']
    ])
  })
})

describe('podParseMarkdown: links', () => {
  it('draws item and file links as their words, never as raw Markdown', () => {
    expect(paragraph('[検証メモ](item:261) と [report.md](file:///Users/demo/report.md)')).toBe(
      '<item>検証メモ</item> と <file>report.md</file>'
    )
  })

  it('keeps a dangerous link as its words only', () => {
    expect(paragraph('[押して](javascript:alert(1))')).toBe('<none>押して</none>')
    expect(paragraph('[開く](intent://x#Intent;end)')).toBe('<none>開く</none>')
  })
})

it.each([
  '[label](<https://exa mple.com>)',
  '[label](https://example.com/a&#x200B;b)',
  '[label](<https://example.com/a\u007fb>)',
  '[label](https://example.com/a\\!b)',
  '[label][ref]\n\n[ref]: <https://example.com/a　b>',
  '<https://example.com/a\uFEFFb>'
])('keeps a link with forbidden raw characters inactive: %s', (source) => {
  expect(paragraph(source)).toMatch(/^<none>.+<\/none>$/)
})

describe('podParseMarkdown: broken and oversized input', () => {
  it('shows unclosed marks as written instead of failing', () => {
    expect(paragraph('**閉じ忘れ と `未完')).toBe('**閉じ忘れ と `未完')
  })

  it('stops indenting past the depth limit but keeps every word', () => {
    const deep = Array.from({ length: 40 }, (_, depth) => `${'  '.repeat(depth)}- 段${depth}`).join(
      '\n'
    )
    const blocks = podParseMarkdown(deep)
    let depth = 0
    let node: PodMdBlock | undefined = blocks[0]
    while (node?.type === 'list') {
      depth += 1
      node = node.items[0]?.blocks.find((block) => block.type === 'list')
    }
    expect(depth).toBe(POD_MARKDOWN_MAX_DEPTH)
    expect(JSON.stringify(blocks)).toContain('段39')
    const quotes = podParseMarkdown(`${'>'.repeat(200)} 深い引用`)
    expect(quotes).toEqual([
      { type: 'paragraph', spans: [{ type: 'text', value: `${'>'.repeat(200)} 深い引用` }] }
    ])
    const lists = podParseMarkdown(
      Array.from({ length: 80 }, (_, depth) => `${'  '.repeat(depth)}- 段${depth}`).join('\n')
    )
    expect(JSON.stringify(lists)).toContain('段79')
  })

  it('keeps an oversized reply entirely plain, including an otherwise copyable fence', () => {
    const huge = `**Before**\n\n\`\`\`ts\n${'x'.repeat(POD_MARKDOWN_MAX_CHARS)}\n\`\`\`\n末尾`
    expect(podParseMarkdown(huge)).toEqual([
      { type: 'paragraph', spans: [{ type: 'text', value: huge }] }
    ])
  })

  it.each([256, 24])('preserves oversized %i-column tables and adjacent Markdown', (columns) => {
    const row = (cell: string) => `|${(cell + '|').repeat(columns)}`
    const table = [row('a'), row('-'), ...Array<string>(255).fill('| **raw** |')].join('\n')
    expect(table.length).toBeLessThan(POD_MARKDOWN_MAX_CHARS)
    expect(podParseMarkdown(`# Before\n\n${table}\n\n# After`)).toEqual([
      { type: 'heading', level: 1, spans: [{ type: 'text', value: 'Before' }] },
      { type: 'paragraph', spans: [{ type: 'text', value: table }] },
      { type: 'heading', level: 1, spans: [{ type: 'text', value: 'After' }] }
    ])
  })

  it('keeps a wide pipe-separated paragraph with a mismatched delimiter row as Markdown', () => {
    const header = `|${'**word**|'.repeat(25)}`
    expect(paragraph(`${header}\n|${'-|'.repeat(24)}`)).toContain('<strong>word</strong>')
  })

  it('preserves oversized table text inside a quote and list item without container markers', () => {
    const header = `|${'x|'.repeat(25)}`
    const delimiter = `|${'-|'.repeat(25)}`
    const row = '| **raw** |'
    const table = {
      type: 'paragraph',
      spans: [{ type: 'text', value: [header, delimiter, row].join('\n') }]
    }
    const heading = { type: 'heading', level: 2, spans: [{ type: 'text', value: 'After' }] }
    expect(podParseMarkdown(`> ${header}\n> ${delimiter}\n> ${row}\n> ## After`)).toEqual([
      { type: 'quote', blocks: [table, heading] }
    ])
    expect(podParseMarkdown(`- ${header}\n  ${delimiter}\n  ${row}\n  ## After`)).toEqual([
      {
        type: 'list',
        ordered: false,
        start: 1,
        items: [{ checked: null, blocks: [table, heading] }]
      }
    ])
  })

  it('stays linear on input built to make regex parsers backtrack', () => {
    const nasty = [
      '*'.repeat(20000),
      '_a'.repeat(20000),
      '['.repeat(20000),
      '`'.repeat(20000),
      '| a '.repeat(5000),
      'https://' + 'a'.repeat(20000)
    ]
    for (const text of nasty) {
      const started = performance.now()
      podParseMarkdown(text)
      expect(performance.now() - started).toBeLessThan(2000)
    }
  })
})
