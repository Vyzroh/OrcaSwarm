import type { RenderAvatar, SwarmMember } from './types'
import { SPRITES, SPRITE_SIZE } from './sprites'

/** CSS for inline pixel-art avatars. */
export const AVATAR_STYLES = `.av{display:inline-block;vertical-align:middle;image-rendering:pixelated;flex:none}`

/** Orca body colours: [main, shade]. Workers get one of these by handle hash; the coordinator is magenta. */
const BODY_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#ff00ff', '#990099'], // magenta
  ['#38bdf8', '#1e6f99'], // blue
  ['#f59e0b', '#8a5a06'] // orange
]

const FIXED: Record<string, string> = {
  w: '#ffffff',
  o: '#1a1a1a',
  k: '#ffc21a',
  d: '#b8860b',
  l: '#ffe08a',
  g: '#404040'
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  // Final avalanche (murmur3 fmix32) so similar handles still spread across colours.
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

function bodyColors(member: SwarmMember): readonly [string, string] {
  if (member.role === 'coordinator') return BODY_COLORS[0]
  return BODY_COLORS[hashString(member.handle || member.key) % BODY_COLORS.length]
}

/** The member's main body colour (used to tint avatar tiles). */
export function memberColor(member: SwarmMember): string {
  return bodyColors(member)[0]
}

function spriteFor(member: SwarmMember): readonly string[] {
  if (member.role === 'coordinator') return SPRITES.coordinator
  if (member.retired) return SPRITES.idle
  if (member.swarmRole === 'verifier') return SPRITES.verifier
  if (member.swarmRole === 'monitor') return SPRITES.monitor
  return SPRITES.worker
}

// Rendered SVG rect strings per sprite + colour, so large boards don't rebuild them per post.
const rectCache = new Map<string, string>()

function spriteRects(rows: readonly string[], body: string, shade: string): string {
  const colors: Record<string, string> = { ...FIXED, b: body, s: shade }
  const rects: string[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const ch = row[x]
      const fill = colors[ch]
      if (!fill) {
        x++
        continue
      }
      let end = x + 1
      while (end < row.length && row[end] === ch) end++
      rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${fill}"/>`)
      x = end
    }
  })
  return rects.join('')
}

export const renderAvatar: RenderAvatar = (member, size) => {
  const rows = spriteFor(member)
  const [body, shade] = bodyColors(member)
  const key = `${rows === SPRITES.worker ? 'w' : rows === SPRITES.coordinator ? 'c' : rows === SPRITES.verifier ? 'v' : rows === SPRITES.monitor ? 'm' : 'i'}|${body}`
  let rects = rectCache.get(key)
  if (rects === undefined) {
    rects = spriteRects(rows, body, shade)
    rectCache.set(key, rects)
  }
  const cls = member.retired ? 'av av-retired' : 'av'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${SPRITE_SIZE} ${SPRITE_SIZE}" ` +
    `shape-rendering="crispEdges" class="${cls}">${rects}</svg>`
  )
}

export function avatarDataUri(member: SwarmMember, size: number): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderAvatar(member, size))}`
}
