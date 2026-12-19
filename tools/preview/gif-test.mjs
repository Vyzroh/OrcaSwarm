// Round-trip check for src/ui/gif.ts: encode random-ish frames, decode with Pillow, compare indices.
import fs from 'node:fs'
import { buildPalette, GifEncoder } from '../../src/ui/gif.ts'
const W = 97, H = 61
const frames = []
for (let f = 0; f < 3; f++) {
  const px = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const v = (i * 7 + f * 31) % 40
    px[i * 4] = v * 6; px[i * 4 + 1] = (v * 13) % 256; px[i * 4 + 2] = f * 80; px[i * 4 + 3] = 255
  }
  frames.push(px)
}
const pal = buildPalette(frames)
const enc = new GifEncoder(W, H, pal)
for (const px of frames) enc.addFrame(px, 100)
fs.writeFileSync(process.argv[2], enc.finish())
fs.writeFileSync(process.argv[3], JSON.stringify(frames.map((px) => Array.from(px))))
