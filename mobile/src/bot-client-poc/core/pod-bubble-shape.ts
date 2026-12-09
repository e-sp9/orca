// Which words draw as a compact pill: one short line ("やあ", "了解", "Done"), so a quick exchange
// keeps its pace instead of every turn taking a full bubble's room. Anything longer, or anything
// with structure (a list, a heading, code), keeps the roomier bubble that long text reads well in.
import { terminalDisplayWidth } from '../../../../src/shared/terminal/display-width/terminal-display-width'
import { podSpansText, type PodMdBlock } from './pod-markdown-model'

/** The widest a pill's line may be, in half-width units (twelve CJK glyphs, or 24 Latin letters):
 *  it stays on one line in a bubble on the narrowest phone. */
export const POD_PILL_MAX_UNITS = 24

/** How wide a line draws, in half-width units: CJK and other full-width glyphs count two. */
export function podTextUnits(text: string): number {
  const withoutEmojiModifiers = text.replace(/(\p{Emoji_Modifier_Base})\p{Emoji_Modifier}/gu, '$1')
  // Explicit emoji presentation occupies two units even for a normally narrow base.
  return terminalDisplayWidth(withoutEmojiModifiers.replace(/\p{Emoji}\uFE0F/gu, '😀'))
}

/** One short line of words. */
export function podIsPillText(text: string): boolean {
  const words = text.trim()
  return (
    words.length > 0 &&
    !/[\r\n\u2028\u2029]/.test(text) &&
    podTextUnits(words) <= POD_PILL_MAX_UNITS
  )
}

/** A bot's reply that is one short paragraph. */
export function podIsPillReply(blocks: readonly PodMdBlock[]): boolean {
  const only = blocks.length === 1 ? blocks[0] : undefined
  return only?.type === 'paragraph' && podIsPillText(podSpansText(only.spans))
}
