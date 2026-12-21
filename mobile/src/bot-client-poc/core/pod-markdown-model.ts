import type { PodMedia } from './pod-media'
// The block tree PodChat draws a bot's Markdown as: paragraphs, headings, lists, quotes, code,
// tables and rules, holding bold / italic / strike / code / link spans. What a link may do is
// decided once, when the reply is read (pod-markdown-link.ts).

/** Where a link goes. Only `web` opens anything (the phone's browser or mail app). */
export type PodLinkTarget =
  | { kind: 'web'; url: string }
  /** `[title](item:261)`: one of the bot's items, drawn as a chip. */
  | { kind: 'item'; number: number }
  /** Only a recognized preview can be opened, through the paired host. */
  | { kind: 'file'; media?: PodMedia }
  /** Any other scheme (`javascript:`, `intent:`, app deep links…): the words only. */
  | { kind: 'none' }

export type PodMdSpan =
  | { type: 'text'; value: string }
  | { type: 'strong' | 'em' | 'del'; children: PodMdSpan[] }
  | { type: 'code'; value: string }
  | {
      type: 'link'
      target: PodLinkTarget
      children: PodMdSpan[]
      /** An address found in running text (linkify), not one written as `<…>` or `[…](…)`: it may
       *  end short of the address as written, at a nested `)`. */
      linkified?: true
    }
  /** Where a still-streaming reply's caret goes. */
  | { type: 'caret' }

export type PodMdAlign = 'left' | 'center' | 'right' | null
export type PodMdHeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

export type PodMdListItem = {
  /** A task item's box, null on a plain item. */
  checked: boolean | null
  blocks: PodMdBlock[]
}

export type PodMdBlock =
  | { type: 'paragraph'; spans: PodMdSpan[] }
  | { type: 'heading'; level: PodMdHeadingLevel; spans: PodMdSpan[] }
  | { type: 'list'; ordered: boolean; start: number; items: PodMdListItem[] }
  | { type: 'quote'; blocks: PodMdBlock[] }
  | { type: 'code'; lang: string | null; value: string }
  | { type: 'table'; align: PodMdAlign[]; head: PodMdSpan[][]; rows: PodMdSpan[][][] }
  | { type: 'rule' }

/** Adds words to the spans, joining them to text just before. */
export function podPushText(spans: PodMdSpan[], value: string): void {
  if (!value) {
    return
  }
  const last = spans[spans.length - 1]
  if (last?.type === 'text') {
    last.value += value
  } else {
    spans.push({ type: 'text', value })
  }
}

export function podSpansText(spans: readonly PodMdSpan[]): string {
  return spans
    .map((span) =>
      span.type === 'text' || span.type === 'code'
        ? span.value
        : span.type === 'caret'
          ? ''
          : podSpansText(span.children)
    )
    .join('')
}
