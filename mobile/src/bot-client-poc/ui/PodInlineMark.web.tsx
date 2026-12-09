// Web twin of PodInlineMark: an inline box in the text's flow (a View would break the line),
// joined to the word after it (a no-wrap run ending in a word joiner) so the mark is never left
// alone at a line's end. The joiner is not selectable, so a copied link stays clean.
import { createElement, type ReactNode } from 'react'

const WORD_JOINER = '\u2060'

export function PodInlineMark({
  size,
  gap,
  children
}: {
  size: number
  gap: number
  children: ReactNode
}) {
  return createElement(
    'span',
    { style: { userSelect: 'none', whiteSpace: 'nowrap' } },
    createElement(
      'span',
      {
        style: {
          display: 'inline-block',
          width: size,
          height: size,
          marginRight: gap,
          verticalAlign: -2.5
        }
      },
      children
    ),
    WORD_JOINER
  )
}
