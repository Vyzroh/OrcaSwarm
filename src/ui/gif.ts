// Minimal animated GIF89a encoder (no dependencies): one global 256-colour palette chosen by
// popularity over sampled frames, nearest-colour mapping on 15-bit keys, standard LZW.

const key15 = (r: number, g: number, b: number): number => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)

/** 256-colour palette by popularity over a few sample frames (RGBA). */
export function buildPalette(samples: Uint8ClampedArray[]): Uint8Array {
  const counts = new Uint32Array(32768)
  for (const px of samples) {
    for (let i = 0; i < px.length; i += 4) counts[key15(px[i], px[i + 1], px[i + 2])]++
  }
  const keys: number[] = []
  for (let k = 0; k < 32768; k++) if (counts[k] > 0) keys.push(k)
  keys.sort((a, b) => counts[b] - counts[a])
  const pal = new Uint8Array(256 * 3)
  const n = Math.min(256, keys.length)
  for (let i = 0; i < n; i++) {
    const k = keys[i]
    pal[i * 3] = ((k >> 10) & 31) * 8 + 4
    pal[i * 3 + 1] = ((k >> 5) & 31) * 8 + 4
    pal[i * 3 + 2] = (k & 31) * 8 + 4
  }
  return pal
}

function makeMapper(pal: Uint8Array): (r: number, g: number, b: number) => number {
  const cache = new Int16Array(32768).fill(-1)
  return (r, g, b) => {
    const k = key15(r, g, b)
    const hit = cache[k]
    if (hit >= 0) return hit
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < 256; i++) {
      const dr = pal[i * 3] - r
      const dg = pal[i * 3 + 1] - g
      const db = pal[i * 3 + 2] - b
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    cache[k] = best
    return best
  }
}

class ByteWriter {
  private buf = new Uint8Array(1 << 20)
  len = 0
  private grow(n: number): void {
    if (this.len + n <= this.buf.length) return
    let size = this.buf.length * 2
    while (size < this.len + n) size *= 2
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }
  byte(b: number): void {
    this.grow(1)
    this.buf[this.len++] = b & 255
  }
  word(w: number): void {
    this.byte(w)
    this.byte(w >> 8)
  }
  bytes(a: ArrayLike<number>): void {
    this.grow(a.length)
    for (let i = 0; i < a.length; i++) this.buf[this.len++] = a[i]
  }
  ascii(s: string): void {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i))
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.len)
  }
}

/** GIF LZW with 8-bit minimum code size; writes sub-blocks into `out`. */
function lzw(indices: Uint8Array, out: ByteWriter): void {
  const MIN = 8
  const CLEAR = 1 << MIN
  const EOI = CLEAR + 1
  out.byte(MIN)
  const block = new Uint8Array(255)
  let blockLen = 0
  let acc = 0
  let accBits = 0
  const flushBlock = (): void => {
    if (blockLen === 0) return
    out.byte(blockLen)
    out.bytes(block.subarray(0, blockLen))
    blockLen = 0
  }
  const emit = (code: number, size: number): void => {
    acc |= code << accBits
    accBits += size
    while (accBits >= 8) {
      block[blockLen++] = acc & 255
      if (blockLen === 255) flushBlock()
      acc >>>= 8
      accBits -= 8
    }
  }
  let dict = new Map<number, number>()
  let next = EOI + 1
  let size = MIN + 1
  emit(CLEAR, size)
  let prefix = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i]
    const k = (prefix << 8) | c
    const found = dict.get(k)
    if (found !== undefined) {
      prefix = found
      continue
    }
    emit(prefix, size)
    if (next < 4096) {
      dict.set(k, next++)
      if (next > 1 << size && size < 12) size++
    } else {
      emit(CLEAR, size)
      dict = new Map()
      next = EOI + 1
      size = MIN + 1
    }
    prefix = c
  }
  emit(prefix, size)
  emit(EOI, size)
  if (accBits > 0) {
    block[blockLen++] = acc & 255
    if (blockLen === 255) flushBlock()
  }
  flushBlock()
  out.byte(0)
}

/** Streaming GIF writer: add frames one at a time, then finish(). */
export class GifEncoder {
  private out = new ByteWriter()
  private map: (r: number, g: number, b: number) => number
  private idx: Uint8Array
  private width: number
  private height: number
  frames = 0

  constructor(width: number, height: number, palette: Uint8Array) {
    this.width = width
    this.height = height
    this.map = makeMapper(palette)
    this.idx = new Uint8Array(width * height)
    const out = this.out
    out.ascii('GIF89a')
    out.word(width)
    out.word(height)
    out.byte(0xf7) // global colour table, 8 bits, 256 entries
    out.byte(0)
    out.byte(0)
    out.bytes(palette)
    out.bytes([0x21, 0xff, 0x0b]) // loop forever
    out.ascii('NETSCAPE2.0')
    out.bytes([0x03, 0x01, 0x00, 0x00, 0x00])
  }

  addFrame(rgba: Uint8ClampedArray, delayMs: number): void {
    const { idx, map, out } = this
    for (let i = 0, j = 0; j < idx.length; i += 4, j++) idx[j] = map(rgba[i], rgba[i + 1], rgba[i + 2])
    out.bytes([0x21, 0xf9, 0x04, 0x00])
    out.word(Math.max(2, Math.round(delayMs / 10)))
    out.bytes([0x00, 0x00])
    out.byte(0x2c)
    out.word(0)
    out.word(0)
    out.word(this.width)
    out.word(this.height)
    out.byte(0)
    lzw(idx, out)
    this.frames++
  }

  finish(): Uint8Array {
    this.out.byte(0x3b)
    return this.out.result()
  }
}
