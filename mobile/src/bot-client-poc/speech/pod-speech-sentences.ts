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

/** Cuts a sentence that runs past `limit` after 、 and the like, then by length. */
function shorter(sentence: string, limit: number): string[] {
  const chars = [...sentence]
  if (chars.length <= limit) {
    return [sentence]
  }
  const clauses: string[] = []
  let clause = ''
  for (const char of chars) {
    clause += char
    if ('、，,；;：:'.includes(char)) {
      clauses.push(clause)
      clause = ''
    }
  }
  if (clause) {
    clauses.push(clause)
  }
  const pieces: string[] = []
  let piece = ''
  for (const each of clauses) {
    if (piece && [...piece].length + [...each].length > limit) {
      pieces.push(piece)
      piece = ''
    }
    if ([...each].length <= limit) {
      piece += each
      continue
    }
    const letters = [...each]
    for (let at = 0; at < letters.length; at += limit) {
      const part = letters.slice(at, at + limit).join('')
      if (at + limit < letters.length) {
        pieces.push(part)
      } else {
        piece = part
      }
    }
  }
  if (piece) {
    pieces.push(piece)
  }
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
      out.length === 0 ? POD_SPEECH_FIRST_CHARS : POD_SPEECH_SENTENCE_CHARS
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
