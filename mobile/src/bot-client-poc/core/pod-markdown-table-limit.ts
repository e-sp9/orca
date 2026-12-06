import type MarkdownIt from 'markdown-it'
import type { RuleBlock } from 'markdown-it/lib/parser_block.mjs'

const MAX_TABLE_COLUMNS = 24
const MAX_TABLE_CELLS = 500
const MAX_AUTOCOMPLETED_TABLE_CELLS = 0x10000

type TableState = Parameters<RuleBlock>[0]

function tableLine(state: TableState, line: number): string {
  return state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line])
}

// Match markdown-it's escapedSplit: a backslash immediately before a pipe escapes it.
function countTableColumns(row: string): number {
  let columns = 1
  for (let pipe = row.indexOf('|'); pipe !== -1; pipe = row.indexOf('|', pipe + 1)) {
    if (row[pipe - 1] !== '\\') {
      columns += pipe === 0 || pipe === row.length - 1 ? 0 : 1
    }
  }
  return row === '|' ? 0 : columns
}

// Mirror table.mjs's header checks without allocating cell tokens.
function tableColumnCount(state: TableState, start: number, end: number): number {
  const delimiterLine = start + 1
  const indent = state.sCount[delimiterLine] - state.blkIndent
  if (
    delimiterLine >= end ||
    indent < 0 ||
    indent >= 4 ||
    state.sCount[start] - state.blkIndent >= 4
  ) {
    return 0
  }
  const delimiter = tableLine(state, delimiterLine)
  if (!/^[|:-][|:\- \t]+$/.test(delimiter) || /^-[ \t]/.test(delimiter)) {
    return 0
  }
  const alignments = delimiter
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
  const header = tableLine(state, start).trim()
  return alignments.every((alignment) => /^:?-+:?$/.test(alignment.trim())) &&
    header.includes('|') &&
    countTableColumns(header) === alignments.length
    ? alignments.length
    : 0
}

function tableEnd(state: TableState, start: number, end: number, columns: number): number {
  const terminators = state.md.block.ruler.getRules('blockquote')
  const parent = state.parentType
  state.parentType = 'table' as typeof parent // markdown-it's type definition omits 'table'.
  let line = start + 2
  let autocompletedCells = 0
  for (; line < end; line += 1) {
    const indent = state.sCount[line] - state.blkIndent
    if (indent < 0 || terminators.some((rule) => rule(state, line, end, true))) {
      break
    }
    const row = tableLine(state, line).trim()
    if (!row || indent >= 4) {
      break
    }
    autocompletedCells += columns - countTableColumns(row)
    if (autocompletedCells > MAX_AUTOCOMPLETED_TABLE_CELLS) {
      break
    }
  }
  state.parentType = parent
  return line
}

export function podLimitTableBlocks(markdown: MarkdownIt): void {
  // `table` is markdown-it's first block rule and interrupts paragraphs and references.
  const [parseTable] = markdown.block.ruler.getRules('')
  markdown.block.ruler.at(
    'table',
    (state, start, end, silent) => {
      const columns = tableColumnCount(state, start, end)
      if (!columns) {
        return parseTable(state, start, end, silent)
      }
      if (silent) {
        return true
      }
      const next = tableEnd(state, start, end, columns)
      if (columns <= MAX_TABLE_COLUMNS && columns * (next - start - 1) <= MAX_TABLE_CELLS) {
        return parseTable(state, start, end, silent)
      }
      const lines: string[] = []
      for (let line = start; line < next; line += 1) {
        lines.push(tableLine(state, line))
      }
      const token = state.push('pod_plain_table', '', 0)
      token.content = lines.join('\n')
      token.map = [start, next]
      state.line = next
      return true
    },
    { alt: ['paragraph', 'reference'] }
  )
}
