// The sentences a reply is spoken in: after 。！？ and line breaks as chibi-tts splits them, with long
// ones cut after 、 (or by length) so the first starts at once and none outruns the model's input.
// Pure and unit-tested; it runs on Hermes, so no Array#toSorted / #toReversed.
import { speechJa } from '../locales/pod-speech-ja'
import {
  POD_SPEECH_CLOSERS as CLOSERS,
  POD_SPEECH_MARKS as MARKS,
  podSpeechHasWords as hasWords
} from './pod-speech-text'

/** The first sentence is kept short so the voice starts soon; later ones may run longer. */
export const POD_SPEECH_FIRST_CHARS = 40
export const POD_SPEECH_SENTENCE_CHARS = 90
/** A very long reply stops here, with a pointer to the screen. */
export const POD_SPEECH_MAX_SENTENCES = 40
const OPENERS = '「『（(【〈《“‘'

/** Adds `piece` to `pieces`, or onto the last one when it has no words of its own (a lone 。 or 」).
 *  Such a tail runs one or two marks past the limit rather than leaving a piece the voice skips. */
function pushPiece(pieces: string[], piece: string): void {
  if (pieces.length > 0 && !hasWords(piece)) {
    pieces[pieces.length - 1] += piece
  } else if (piece) {
    pieces.push(piece)
  }
}

/** Cuts a sentence after 、 and the like, then by length: the first piece within `first`, every
 *  later one within `rest`. */
function shorter(sentence: string, first: number, rest: number): string[] {
  const chars = [...sentence]
  if (chars.length <= first) {
    return [sentence]
  }
  const clauses: string[][] = []
  let clause: string[] = []
  for (const char of chars) {
    clause.push(char)
    if ('、，,；;：:'.includes(char)) {
      clauses.push(clause)
      clause = []
    }
  }
  if (clause.length > 0) {
    clauses.push(clause)
  }
  const pieces: string[] = []
  let piece: string[] = []
  const limit = () => (pieces.length === 0 ? first : rest)
  const close = () => {
    pushPiece(pieces, piece.join(''))
    piece = []
  }
  for (const each of clauses) {
    if (piece.length > 0 && piece.length + each.length > limit()) {
      close()
    }
    let at = 0
    // A clause longer than the room left is cut by length; a tail without words stays on.
    while (each.length - at > limit() - piece.length) {
      const room = limit() - piece.length
      const cut = hasWords(each.slice(at + room).join('')) ? room : each.length - at
      piece.push(...each.slice(at, at + cut))
      at += cut
      close()
    }
    piece.push(...each.slice(at))
  }
  close()
  return pieces
}

/** Text in sentences: after 。！？ and line breaks, the marks and closing brackets right after kept. */
function splitSentences(text: string): string[] {
  const parts: string[] = []
  for (const line of text.split('\n')) {
    let current = ''
    let depth = 0
    let ended = false
    for (const char of line.trim()) {
      if (ended && (CLOSERS.includes(char) || MARKS.includes(char))) {
        current += char
        continue
      }
      if (ended) {
        parts.push(current.trim())
        current = ''
        ended = false
      }
      current += char
      if (OPENERS.includes(char)) {
        depth += 1
      } else if (CLOSERS.includes(char) && depth > 0) {
        depth -= 1
      } else if (MARKS.includes(char) && depth === 0) {
        ended = true
      }
    }
    if (current.trim()) {
      parts.push(current.trim())
    }
  }
  const merged: string[] = []
  for (const part of parts) {
    if (merged.length > 0 && !hasWords(part)) {
      merged[merged.length - 1] += part
    } else {
      merged.push(part)
    }
  }
  return merged.filter(hasWords)
}

/**
 * The sentences to speak, in order: the first at most POD_SPEECH_FIRST_CHARS so the voice starts at
 * once, the rest at most POD_SPEECH_SENTENCE_CHARS, and no more than POD_SPEECH_MAX_SENTENCES (the
 * rest left to the screen).
 */
export function podSpeechSentences(text: string): string[] {
  const out: string[] = []
  for (const sentence of splitSentences(text)) {
    for (const piece of shorter(
      sentence,
      out.length === 0 ? POD_SPEECH_FIRST_CHARS : POD_SPEECH_SENTENCE_CHARS,
      POD_SPEECH_SENTENCE_CHARS
    )) {
      if (hasWords(piece)) {
        out.push(piece.trim())
      }
    }
  }
  if (out.length > POD_SPEECH_MAX_SENTENCES) {
    return [...out.slice(0, POD_SPEECH_MAX_SENTENCES - 1), speechJa.moreOnScreen]
  }
  return out
}
