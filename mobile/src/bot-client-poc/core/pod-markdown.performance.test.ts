import MarkdownIt from 'markdown-it'
import { expect, it, vi } from 'vitest'
import { POD_MARKDOWN_MAX_CHARS, podParseMarkdown } from './pod-markdown'

it('renders 27 sparse oversized tables as plain text without allocating any cell tokens', () => {
  const table = [
    `|${'a|'.repeat(181)}`,
    `|${'-|'.repeat(181)}`,
    ...Array<string>(364).fill('x')
  ].join('\n')
  const source = `# Before\n\n${Array<string>(27).fill(table).join('\n\n')}\n# After`
  expect(source.length).toBeLessThan(POD_MARKDOWN_MAX_CHARS)

  const blockState = new MarkdownIt().block.State.prototype
  const push = blockState.push
  const tokens = vi.spyOn(blockState, 'push').mockImplementation(function (
    this: typeof blockState,
    type,
    tag,
    nesting
  ) {
    if (type === 'th_open' || type === 'td_open') {
      throw new Error(`unexpected cell token: ${type}`)
    }
    return push.call(this, type, tag, nesting)
  })
  const started = performance.now()
  try {
    const blocks = podParseMarkdown(source)
    const elapsed = performance.now() - started
    console.info(`27 oversized tables (${source.length} chars): ${elapsed.toFixed(2)} ms`)
    expect(elapsed).toBeLessThan(750)
    expect(tokens.mock.calls.filter(([type]) => type === 'pod_plain_table')).toHaveLength(27)
    expect(blocks).toEqual([
      { type: 'heading', level: 1, spans: [{ type: 'text', value: 'Before' }] },
      ...Array.from({ length: 27 }, () => ({
        type: 'paragraph',
        spans: [{ type: 'text', value: table }]
      })),
      { type: 'heading', level: 1, spans: [{ type: 'text', value: 'After' }] }
    ])
  } finally {
    tokens.mockRestore()
  }
})
