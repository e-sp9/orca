// Inflate (RFC 1951) in plain JS for PodChat's PNG reader, the way zlib's `puff` reference decoder
// does it: small and exact rather than fast, which is plenty for a desktop picture read once per
// upload version.

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258
]
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0
]
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577
]
const DISTANCE_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13
]
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

type Huffman = { counts: Uint16Array; symbols: Uint16Array }

function huffman(lengths: Uint8Array, from: number, count: number): Huffman {
  const counts = new Uint16Array(16)
  for (let index = 0; index < count; index += 1) {
    const length = lengths[from + index] ?? 0
    counts[length] = (counts[length] ?? 0) + 1
  }
  counts[0] = 0
  const offsets = new Uint16Array(16)
  for (let length = 1; length < 16; length += 1) {
    offsets[length] = (offsets[length - 1] ?? 0) + (counts[length - 1] ?? 0)
  }
  const symbols = new Uint16Array(count)
  for (let index = 0; index < count; index += 1) {
    const length = lengths[from + index] ?? 0
    if (length > 0) {
      const at = offsets[length] ?? 0
      symbols[at] = index
      offsets[length] = at + 1
    }
  }
  return { counts, symbols }
}

function fixedTables(): { literals: Huffman; distances: Huffman } {
  const lengths = new Uint8Array(320)
  lengths.fill(8, 0, 144)
  lengths.fill(9, 144, 256)
  lengths.fill(7, 256, 280)
  lengths.fill(8, 280, 288)
  lengths.fill(5, 288, 318)
  return { literals: huffman(lengths, 0, 288), distances: huffman(lengths, 288, 30) }
}

let fixed: ReturnType<typeof fixedTables> | null = null

class PodInflateError extends Error {}

/** Inflates a raw deflate stream from `start` into `out`, which must hold all of it exactly. */
export function podInflate(data: Uint8Array, start: number, out: Uint8Array): void {
  let at = start
  let bitBuffer = 0
  let bitCount = 0
  let written = 0
  const bits = (need: number): number => {
    while (bitCount < need) {
      if (at >= data.length) {
        throw new PodInflateError('The stream ended early')
      }
      bitBuffer |= (data[at] ?? 0) << bitCount
      at += 1
      bitCount += 8
    }
    const value = bitBuffer & ((1 << need) - 1)
    bitBuffer >>>= need
    bitCount -= need
    return value
  }
  const decode = (table: Huffman): number => {
    let code = 0
    let first = 0
    let index = 0
    for (let length = 1; length < 16; length += 1) {
      code |= bits(1)
      const count = table.counts[length] ?? 0
      if (code - count < first) {
        return table.symbols[index + (code - first)] ?? 0
      }
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    throw new PodInflateError('A code is not in its table')
  }
  const codes = (literals: Huffman, distances: Huffman): void => {
    for (;;) {
      const symbol = decode(literals)
      if (symbol < 256) {
        if (written >= out.length) {
          throw new PodInflateError('Too much data')
        }
        out[written] = symbol
        written += 1
      } else if (symbol === 256) {
        return
      } else {
        const lengthIndex = symbol - 257
        if (lengthIndex >= 29) {
          throw new PodInflateError('Bad length')
        }
        const length = (LENGTH_BASE[lengthIndex] ?? 0) + bits(LENGTH_EXTRA[lengthIndex] ?? 0)
        const distanceIndex = decode(distances)
        if (distanceIndex >= 30) {
          throw new PodInflateError('Bad distance')
        }
        const distance =
          (DISTANCE_BASE[distanceIndex] ?? 0) + bits(DISTANCE_EXTRA[distanceIndex] ?? 0)
        if (distance > written || written + length > out.length) {
          throw new PodInflateError('Bad copy')
        }
        for (let left = length; left > 0; left -= 1) {
          out[written] = out[written - distance] ?? 0
          written += 1
        }
      }
    }
  }
  const dynamic = (): void => {
    const literalCount = bits(5) + 257
    const distanceCount = bits(5) + 1
    const codeCount = bits(4) + 4
    if (literalCount > 286 || distanceCount > 30) {
      throw new PodInflateError('Bad counts')
    }
    const codeLengths = new Uint8Array(19)
    for (let index = 0; index < codeCount; index += 1) {
      codeLengths[CODE_LENGTH_ORDER[index] ?? 0] = bits(3)
    }
    const lengthCodes = huffman(codeLengths, 0, 19)
    const lengths = new Uint8Array(literalCount + distanceCount)
    let index = 0
    while (index < lengths.length) {
      const symbol = decode(lengthCodes)
      if (symbol < 16) {
        lengths[index] = symbol
        index += 1
        continue
      }
      let repeat = 0
      let value = 0
      if (symbol === 16) {
        if (index === 0) {
          throw new PodInflateError('Nothing to repeat')
        }
        value = lengths[index - 1] ?? 0
        repeat = 3 + bits(2)
      } else {
        repeat = symbol === 17 ? 3 + bits(3) : 11 + bits(7)
      }
      if (index + repeat > lengths.length) {
        throw new PodInflateError('Too many lengths')
      }
      lengths.fill(value, index, index + repeat)
      index += repeat
    }
    if (lengths[256] === 0) {
      throw new PodInflateError('No end code')
    }
    codes(huffman(lengths, 0, literalCount), huffman(lengths, literalCount, distanceCount))
  }

  let last = 0
  while (last === 0) {
    last = bits(1)
    const type = bits(2)
    if (type === 0) {
      bitBuffer = 0
      bitCount = 0
      const length = (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8)
      at += 4
      if (at + length > data.length || written + length > out.length) {
        throw new PodInflateError('Bad stored block')
      }
      out.set(data.subarray(at, at + length), written)
      at += length
      written += length
    } else if (type === 1) {
      fixed ??= fixedTables()
      codes(fixed.literals, fixed.distances)
    } else if (type === 2) {
      dynamic()
    } else {
      throw new PodInflateError('Bad block type')
    }
  }
  if (written !== out.length) {
    throw new PodInflateError('Too little data')
  }
}
