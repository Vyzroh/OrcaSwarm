// Graph tab renderer: timeline scrubber, hive hexagons, mention network.
// Pure string builders only; the panel wires clicks via the data-* hooks.
import type { OrchMessage, PlanLedger } from '../protocol'
import type { HiveGroup, MentionEdge, SwarmMember, SwarmModel } from './types'
import { escapeHtml, formatRelativeTime } from './format'

export interface GraphInput {
  model: SwarmModel
  edges: MentionEdge[]
  hive: HiveGroup[]
  avatar: (m: SwarmMember, size: number) => string
  avatarUri: (m: SwarmMember, size: number) => string
  /** Handles addressed by a post (see model.mentionedHandles). */
  mentioned: (m: OrchMessage) => string[]
  plan: PlanLedger | null
}

export interface GraphOptions {
  view: 'hive' | 'mentions'
  upto: number
  playing: boolean
  hideInactive: boolean
  expandAll: boolean
  /** Lift the MAX_MENTION_NODES cap in the Mentions view. */
  showAll: boolean
  pacing: 'even' | 'real'
  speed: 1 | 2 | 4
}

const HEX_POINTS = '25,0.8 75,0.8 99.2,43.3 75,85.8 25,85.8 0.8,43.3'

const ARROW_MARKER =
  '<marker id="gr-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">' +
  '<path d="M0.5,0.8 L7,4 L0.5,7.2" fill="none" stroke="#8a8a92" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</marker>'

const VBW = 760
const MAX_HIVE_CELLS = 6
const MAX_MENTION_NODES = 14

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo
  return Math.max(lo, Math.min(v, hi))
}

function round1(v: number): string {
  return String(Math.round(v * 10) / 10)
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  return s.slice(0, max - 1) + '…'
}

/** "4h 11m" / "12m" / "35s" from a millisecond span. */
function formatSpan(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s'
  const sec = Math.max(0, Math.round(ms / 1000))
  if (sec < 60) return `${sec}s`
  const mins = Math.floor(sec / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const rem = mins % 60
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`
}

function hexColor(id: HiveGroup['id']): string {
  if (id === 'done') return 'var(--sw-done)'
  if (id === 'live') return 'var(--sw-info-fg)'
  return 'var(--sw-err-fg)'
}

/** Flat-top hexagon outline filling its box. */
function hexOutline(color: string): string {
  return (
    '<svg class="gr-hex-outline" viewBox="0 0 100 86.6" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
    `<polygon points="${HEX_POINTS}" fill="${color}" fill-opacity="0.07" stroke="${color}" stroke-opacity="0.85" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>` +
    '</svg>'
  )
}

function statusDotColor(m: SwarmMember): string {
  if (m.status === 'done') return 'var(--sw-done)'
  if (m.status === 'failed') return 'var(--sw-err-fg)'
  return 'var(--sw-info-fg)'
}

function renderHiveGroup(input: GraphInput, group: HiveGroup, slot: string): string {
  const color = hexColor(group.id)
  const overflow = group.members.length > MAX_HIVE_CELLS
  const shown = group.members.slice(0, overflow ? MAX_HIVE_CELLS - 1 : MAX_HIVE_CELLS)
  const cells = shown
    .map(
      (m) =>
        '<div class="gr-cell">' +
        // Full colour in every hex (members are never greyed out here).
        `<span class="gr-avatar">${input.avatar({ ...m, retired: false }, 34)}<span class="gr-live-dot" style="background:${statusDotColor(m)}"></span></span>` +
        `<span class="gr-handle" title="@${escapeHtml(m.handle)}">${escapeHtml(truncate(m.handle, 11))}</span>` +
        '</div>'
    )
    .join('')
  const remaining = group.members.length - shown.length
  const moreCell = remaining > 0 ? `<div class="gr-cell gr-more"><span class="gr-more-label">+${remaining} more</span></div>` : ''
  return (
    `<div class="gr-hex ${slot}">` +
    hexOutline(color) +
    '<div class="gr-hex-body">' +
    `<div class="gr-hex-head">${escapeHtml(group.title)}</div><div class="gr-hex-count">${group.members.length}</div>` +
    `<div class="gr-grid">${cells}${moreCell}</div>` +
    '</div></div>'
  )
}

function renderCoordinatorHex(input: GraphInput, slot: string): string {
  const plan = input.plan && input.plan.tasks.length > 0 ? input.plan : null
  const tasks = plan
    ? { total: plan.tasks.length, done: plan.tasks.filter((t) => t.status === 'done').length }
    : input.model.tasks
  const allDone = tasks.total > 0 && tasks.done === tasks.total
  const color = allDone ? 'var(--sw-done)' : 'var(--sw-info-fg)'
  return (
    `<div class="gr-hex gr-coord-hex ${slot}">` +
    hexOutline(color) +
    '<div class="gr-hex-body gr-coord-body">' +
    `<span class="gr-avatar">${input.avatar(input.model.coordinator, 72)}</span>` +
    '<div class="gr-coord-name">Coordinator</div>' +
    `<div class="gr-coord-sub">${tasks.done} of ${tasks.total} done</div>` +
    '</div></div>'
  )
}

/** Honeycomb: coordinator bottom-centre, Done above it, Working upper-left, Failed upper-right. */
function renderHive(input: GraphInput): string {
  const groups = input.hive.filter((g) => g.members.length > 0)
  const byId = new Map(groups.map((g) => [g.id, g]))
  const sides = byId.has('live') || byId.has('failed')
  const top = byId.get('done')
  const parts: string[] = []
  if (top) parts.push(renderHiveGroup(input, top, 'gr-slot-up'))
  const live = byId.get('live')
  const failed = byId.get('failed')
  if (live) parts.push(renderHiveGroup(input, live, 'gr-slot-ul'))
  if (failed) parts.push(renderHiveGroup(input, failed, 'gr-slot-ur'))
  parts.push(renderCoordinatorHex(input, 'gr-slot-coord'))
  return `<div class="gr-canvas"><div class="gr-comb${sides ? ' gr-comb-wide' : ''}">${parts.join('')}</div></div>`
}

interface NodePos {
  key: string
  member: SwarmMember
  x: number
  y: number
  w: number
  h: number
}

function nodeWidth(handle: string): number {
  const len = Math.min(handle.length, 16)
  return Math.max(84, Math.min(150, 40 + len * 7))
}

/** Deterministically nudge ellipse-placed pills apart until none overlap. */
function relaxNodes(coord: NodePos, workers: NodePos[], vbH: number): void {
  const GX = 8
  const GY = 6
  for (let iter = 0; iter < 200; iter++) {
    let moved = 0
    for (const a of workers) {
      const ox = (a.w + coord.w) / 2 + GX - Math.abs(a.x - coord.x)
      const oy = (a.h + coord.h) / 2 + GY - Math.abs(a.y - coord.y)
      if (ox > 0 && oy > 0) {
        a.y += oy
        moved++
      }
    }
    for (let i = 0; i < workers.length; i++) {
      for (let j = i + 1; j < workers.length; j++) {
        const a = workers[i]
        const b = workers[j]
        const ox = (a.w + b.w) / 2 + GX - Math.abs(a.x - b.x)
        const oy = (a.h + b.h) / 2 + GY - Math.abs(a.y - b.y)
        if (ox > 0 && oy > 0) {
          if (ox < oy) {
            const dir = a.x >= b.x ? 1 : -1
            a.x += (dir * ox) / 2
            b.x -= (dir * ox) / 2
          } else {
            const dir = a.y >= b.y ? 1 : -1
            a.y += (dir * oy) / 2
            b.y -= (dir * oy) / 2
          }
          moved++
        }
      }
    }
    for (const a of workers) {
      a.x = clamp(a.x, a.w / 2 + 4, VBW - a.w / 2 - 4)
      a.y = clamp(a.y, a.h / 2 + 4, vbH - a.h / 2 - 4)
    }
    if (moved === 0) break
  }
}

function layoutNodes(model: SwarmModel, workers: SwarmMember[], vbH: number): NodePos[] {
  const all = [model.coordinator, ...workers]
  const n = all.length
  const rx = n <= 3 ? 220 : 290
  const ry = (vbH - 70) / 2
  const cy = vbH / 2 + 4
  const nodes: NodePos[] = all.map((m, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return {
      key: m.key,
      member: m,
      x: VBW / 2 + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
      w: nodeWidth(m.handle),
      h: m.role === 'coordinator' ? 30 : 28
    }
  })
  const [coordNode, ...workerNodes] = nodes
  relaxNodes(coordNode, workerNodes, vbH)
  return nodes
}

function boundaryPoint(node: NodePos, dx: number, dy: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const tx = ux !== 0 ? node.w / 2 / Math.abs(ux) : Infinity
  const ty = uy !== 0 ? node.h / 2 / Math.abs(uy) : Infinity
  const k = Math.min(tx, ty)
  return { x: node.x + ux * k, y: node.y + uy * k }
}

function renderEdge(edge: MentionEdge, posByKey: Map<string, NodePos>, hot = false): string {
  const a = posByKey.get(edge.fromKey)
  const b = posByKey.get(edge.toKey)
  if (!a || !b || a.key === b.key) return ''

  const dx = b.x - a.x
  const dy = b.y - a.y
  const dist = Math.hypot(dx, dy) || 1
  // Bend to the right of the travel direction. Because the perpendicular is
  // derived from from->to, A->B and B->A naturally land on opposite sides.
  const offset = Math.min(52, dist * 0.24)
  const cx = (a.x + b.x) / 2 + (-dy / dist) * offset
  const cy = (a.y + b.y) / 2 + (dx / dist) * offset

  const s = boundaryPoint(a, cx - a.x, cy - a.y)
  const t = boundaryPoint(b, cx - b.x, cy - b.y)
  const width = Math.min(5, 1 + Math.log2(Math.max(1, edge.count)))
  const mx = 0.25 * s.x + 0.5 * cx + 0.25 * t.x
  const my = 0.25 * s.y + 0.5 * cy + 0.25 * t.y

  return (
    `<path class="gr-edge" d="M ${round1(s.x)} ${round1(s.y)} Q ${round1(cx)} ${round1(cy)} ${round1(t.x)} ${round1(t.y)}" ` +
    `stroke-width="${round1(hot ? Math.max(2, width) : width)}" marker-end="url(#${hot ? 'gr-arrow-hot' : 'gr-arrow'})"${hot ? ' style="stroke:#ffffff;stroke-opacity:1"' : ''}/>` +
    `<text class="gr-edge-label" x="${round1(mx)}" y="${round1(my + 3)}" text-anchor="middle">${edge.count}</text>`
  )
}

function renderNode(node: NodePos, avatarUri: (m: SwarmMember, size: number) => string, silent: boolean): string {
  const m = node.member
  const cls = ['gr-node']
  if (m.role === 'coordinator') cls.push('gr-is-coord')
  if (m.retired) cls.push('gr-is-retired')
  if (m.swarmRole === 'verifier') cls.push('gr-is-verifier')
  if (m.swarmRole === 'monitor') cls.push('gr-is-monitor')
  const x = node.x - node.w / 2
  const y = node.y - node.h / 2
  const label = truncate(m.handle, 16)
  // Dashed outer ring: this member posted at least once without addressing anyone.
  const ring = silent
    ? `<rect class="gr-node-ring" x="${round1(x - 4)}" y="${round1(y - 4)}" width="${round1(node.w + 8)}" height="${round1(node.h + 8)}" rx="${round1(node.h / 2 + 4)}"/>`
    : ''
  return (
    `<g class="${cls.join(' ')}">` +
    ring +
    `<rect class="gr-node-box" x="${round1(x)}" y="${round1(y)}" width="${round1(node.w)}" height="${round1(node.h)}" rx="${round1(node.h / 2)}"/>` +
    `<image href="${escapeHtml(avatarUri(m, 20))}" x="${round1(x + 8)}" y="${round1(node.y - 10)}" width="20" height="20"/>` +
    `<text class="gr-node-label" x="${round1(x + 33)}" y="${round1(node.y + 4.5)}">${escapeHtml(label)}</text>` +
    '</g>'
  )
}

function expandedEdges(input: GraphInput, upto: number): MentionEdge[] {
  const { model } = input
  const handleToKey = new Map(
    [model.coordinator, ...model.workers].map((m) => [m.handle.toLowerCase(), m.key] as const)
  )
  const counts = new Map<string, number>()
  const bump = (from: string, to: string): void => {
    if (!from || !to || from === to) return
    const k = `${from}\u0000${to}`
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const posts = model.posts.slice(0, upto + 1)
  for (const p of posts) {
    if (!model.byKey.has(p.fromKey)) continue
    const targets = new Set<string>()
    if (model.byKey.has(p.toKey)) targets.add(p.toKey)
    for (const h of input.mentioned(p)) {
      const k = handleToKey.get(h.toLowerCase())
      if (k) targets.add(k)
    }
    for (const t of targets) bump(p.fromKey, t)
  }
  return [...counts].map(([k, count]) => {
    const [fromKey, toKey] = k.split('\u0000')
    return { fromKey, toKey, count }
  })
}

/** Workers shown in the Mentions view (capped, busiest first). */
function selectMentionWorkers(
  input: GraphInput,
  edges: MentionEdge[],
  hideInactive: boolean,
  showAll = false
): { workers: SwarmMember[]; hiddenCount: number } {
  const { model } = input
  const activeKeys = new Set<string>()
  for (const e of edges) {
    activeKeys.add(e.fromKey)
    activeKeys.add(e.toKey)
  }

  let workers = hideInactive
    ? model.workers.filter((w) => activeKeys.has(w.key))
    : model.workers

  let hiddenCount = 0
  if (!showAll && workers.length > MAX_MENTION_NODES) {
    const totals = new Map<string, number>()
    for (const e of edges) {
      totals.set(e.fromKey, (totals.get(e.fromKey) ?? 0) + e.count)
      totals.set(e.toKey, (totals.get(e.toKey) ?? 0) + e.count)
    }
    const ranked = workers
      .map((m, i) => ({ m, i, score: totals.get(m.key) ?? 0 }))
      .sort((a, b) => b.score - a.score || a.i - b.i)
    const keep = new Set(ranked.slice(0, MAX_MENTION_NODES).map((r) => r.m.key))
    hiddenCount = workers.length - MAX_MENTION_NODES
    workers = workers.filter((w) => keep.has(w.key))
  }
  return { workers, hiddenCount }
}

function mentionsVbH(workerCount: number): number {
  // Up to the node cap the canvas tops out at 560; "Show all" lets it grow so nodes stay legible.
  const cap = workerCount > MAX_MENTION_NODES ? 1200 : 560
  return clamp(330 + Math.max(0, workerCount - 5) * 26, 330, cap)
}

function silentKeys(input: GraphInput, upto: number): Set<string> {
  const { model } = input
  const silent = new Set<string>()
  for (const p of model.posts.slice(0, upto + 1)) {
    if (!model.byKey.has(p.fromKey)) continue
    if (!model.byKey.has(p.toKey) && input.mentioned(p).length === 0) silent.add(p.fromKey)
  }
  return silent
}

function renderMentions(input: GraphInput, hideInactive: boolean, expandAll: boolean, showAll: boolean, upto: number): string {
  const { model } = input
  const edges = expandAll ? expandedEdges(input, upto) : input.edges
  // "Inactive" = no mentions up to the scrub point. Retired workers stay, or scrubbing back
  // through a long run shows empty steps because everyone who talked then has since finished.
  const { workers, hiddenCount } = selectMentionWorkers(input, edges, hideInactive, showAll)

  const vbH = mentionsVbH(workers.length)
  const nodes = layoutNodes(model, workers, vbH)
  const posByKey = new Map<string, NodePos>(nodes.map((n) => [n.key, n]))
  const visibleEdges = edges.filter(
    (e) => e.fromKey !== e.toKey && posByKey.has(e.fromKey) && posByKey.has(e.toKey)
  )
  const edgeHtml = visibleEdges.map((e) => renderEdge(e, posByKey)).join('')
  const silent = silentKeys(input, upto)
  const nodeHtml = nodes.map((n) => renderNode(n, input.avatarUri, silent.has(n.key))).join('')

  const notes: string[] = []
  if (visibleEdges.length === 0) notes.push('<div class="gr-note">No messages yet</div>')
  if (hiddenCount > 0) {
    notes.push(
      `<div class="gr-note">+${hiddenCount} members hidden · <button class="gr-note-btn" type="button" data-graph-act="show-all">Show all</button></div>`
    )
  } else if (showAll && workers.length > MAX_MENTION_NODES) {
    notes.push('<div class="gr-note"><button class="gr-note-btn" type="button" data-graph-act="show-fewer">Show fewer</button></div>')
  }

  return (
    '<div class="gr-canvas">' +
    `<svg class="gr-svg" id="graphSvg" viewBox="0 0 ${VBW} ${vbH}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Mention graph">` +
    `<defs>${ARROW_MARKER}</defs>` +
    `<g class="gr-edges">${edgeHtml}</g>` +
    `<g class="gr-nodes">${nodeHtml}</g>` +
    '</svg>' +
    notes.join('') +
    '</div>'
  )
}

const ICON_FIRST =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><rect x="3" y="3" width="1.8" height="10" rx="0.6"/><path d="M13 3.6v8.8L6.2 8Z"/></svg>'
const ICON_PREV =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 5.5 8 10 12.5"/></svg>'
const ICON_NEXT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'
const ICON_PLAY = '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M4.5 2.8v10.4L13 8Z"/></svg>'
const ICON_PAUSE =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><rect x="4" y="3" width="2.8" height="10" rx="0.7"/><rect x="9.2" y="3" width="2.8" height="10" rx="0.7"/></svg>'
const ICON_DOWNLOAD =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10"/></svg>'

function legendLine(color: string, dashed = false, arrow = false): string {
  return (
    `<svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true"><path d="M1 4 H${arrow ? 17 : 21}" stroke="${color}" stroke-width="1.6"${dashed ? ' stroke-dasharray="3 2.5"' : ''}/>` +
    (arrow ? `<path d="M15 1.2 L20 4 L15 6.8" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/>` : '') +
    '</svg>'
  )
}

export function renderGraph(input: GraphInput, opts: GraphOptions): string {
  const posts = input.model.posts
  const lastIndex = posts.length - 1
  const hasPosts = posts.length > 0
  const upto = hasPosts ? clamp(opts.upto, 0, lastIndex) : 0
  const isLive = hasPosts && upto === lastIndex
  const disabled = hasPosts ? '' : ' disabled'

  let livePill: string
  if (!hasPosts) {
    livePill = '<span class="gr-live gr-is-muted">No posts</span>'
  } else if (isLive) {
    livePill = '<span class="gr-live gr-is-live"><span class="gr-dot"></span>Live</span>'
  } else {
    const post = posts[upto]
    livePill = `<span class="gr-live" title="${escapeHtml(post.createdAt)}">#${post.seq} · ${escapeHtml(formatRelativeTime(post.createdAt))}</span>`
  }

  const pct = lastIndex > 0 ? (upto / lastIndex) * 100 : 100
  const timeline =
    '<div class="gr-timeline">' +
    `<button class="gr-btn" type="button" data-graph-act="first" title="First post"${disabled}>${ICON_FIRST}</button>` +
    `<button class="gr-btn" type="button" data-graph-act="prev" title="Previous post"${disabled}>${ICON_PREV}</button>` +
    `<button class="gr-btn gr-play" type="button" data-graph-act="play" title="${opts.playing ? 'Pause' : 'Play'} timeline"${disabled}>${opts.playing ? ICON_PAUSE : ICON_PLAY}</button>` +
    `<button class="gr-btn" type="button" data-graph-act="next" title="Next post"${disabled || (isLive ? ' disabled' : '')}>${ICON_NEXT}</button>` +
    `<input class="gr-scrub" type="range" id="graphScrub" min="0" max="${Math.max(0, lastIndex)}" value="${upto}" style="--pct:${round1(pct)}%" aria-label="Timeline position"${disabled} />` +
    livePill +
    '</div>'

  const sw = (id: string, on: boolean, label: string): string =>
    `<label class="gr-toggle"><input type="checkbox" class="gr-switch" id="${id}"${on ? ' checked' : ''} />${label}</label>`
  const toggles = opts.view === 'mentions' ? sw('graphHideInactive', opts.hideInactive, 'Hide inactive') + sw('graphExpandAll', opts.expandAll, 'Expand @all') : ''
  const sel = (attr: string, cur: string, items: Array<[string, string]>): string =>
    `<select class="gr-select" ${attr} aria-label="${attr}">${items
      .map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`)
      .join('')}</select>`
  const pacingSel =
    sel('data-graph-pacing', opts.pacing, [['even', 'Even pacing'], ['real', 'Real time']]) +
    sel('data-graph-speed', String(opts.speed), [['1', '1×'], ['2', '2×'], ['4', '4×']])

  const info =
    '<div class="gr-info">' +
    `<span class="gr-count"><b>${upto + 1} posts</b> over ${escapeHtml(formatSpan(input.model.spanMs))}</span>` +
    '<span class="gr-info-spacer"></span>' +
    '<div class="gr-seg" role="group" aria-label="Graph view">' +
    `<button class="gr-seg-btn${opts.view === 'hive' ? ' gr-is-active' : ''}" type="button" data-graph-view="hive">Hive</button>` +
    `<button class="gr-seg-btn${opts.view === 'mentions' ? ' gr-is-active' : ''}" type="button" data-graph-view="mentions">Mentions</button>` +
    '</div>' +
    toggles +
    pacingSel +
    '</div>' +
    (opts.view === 'mentions' && hasPosts
      ? `<div class="gr-actions"><button class="gr-link" type="button" data-graph-act="export-gif">${ICON_DOWNLOAD} Export GIF</button></div>`
      : '')

  let canvas: string
  if (input.model.workers.length === 0) {
    canvas = '<div class="gr-empty">No workers in this run yet.</div>'
  } else if (opts.view === 'hive') {
    canvas = renderHive(input)
  } else {
    canvas = renderMentions(input, opts.hideInactive, opts.expandAll, opts.showAll, upto)
  }

  let legend: string
  if (opts.view === 'hive') {
    legend =
      `<span>${legendLine('var(--sw-done)')}Done</span>` +
      `<span>${legendLine('var(--sw-info-fg)')}Working</span>` +
      `<span>${legendLine('var(--sw-err-fg)')}Failed</span>`
  } else {
    const allPosts = posts.slice(0, upto + 1).filter((p) => /(^|[^\w@])@all\b/i.test(p.body)).length
    legend =
      `<span>${legendLine('#8a8a92', false, true)}@mention, width = count</span>` +
      '<span><svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect x="1" y="1" width="16" height="10" rx="5" fill="none" stroke="#8a8a92" stroke-dasharray="2 2"/></svg>posted with no mention</span>' +
      (allPosts > 0 ? `<span><span class="gr-chip">@all ${allPosts}</span>@all posts, drawn by Expand @all</span>` : '')
  }

  return `<div class="gr-root">${timeline}${info}${canvas}<div class="gr-legend">${legend}</div></div>`
}

export const GRAPH_STYLES = `
.gr-root { display: flex; flex-direction: column; gap: 10px; font-size: 13px; min-width: 0; }
.gr-timeline { display: flex; align-items: center; gap: 6px; min-width: 0; }
.gr-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: none;
  border-radius: 7px; background: transparent; color: var(--sw-muted); line-height: 1; }
.gr-btn:hover:not(:disabled) { color: var(--sw-fg); background: var(--sw-card-hover); }
.gr-btn:disabled { opacity: 0.35; cursor: default; }
.gr-play { background: #222226; color: var(--sw-fg); }
html.light .gr-play { background: rgba(15, 23, 42, 0.08); }
.gr-scrub { flex: 1; min-width: 56px; height: 16px; margin: 0 10px; appearance: none; -webkit-appearance: none; background: transparent; cursor: pointer; }
.gr-scrub::-webkit-slider-runnable-track { height: 3px; border-radius: 3px;
  background: linear-gradient(to right, #c8c8cc var(--pct, 100%), #3a3a40 var(--pct, 100%)); }
.gr-scrub::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4.5px; border-radius: 50%; background: #fff; border: none; }
.gr-scrub::-moz-range-track { height: 3px; border-radius: 3px; background: #3a3a40; }
.gr-scrub::-moz-range-progress { height: 3px; border-radius: 3px; background: #c8c8cc; }
.gr-scrub::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #fff; border: none; }
.gr-scrub:disabled { opacity: 0.4; }
.gr-live { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--sw-muted); white-space: nowrap; }
.gr-live.gr-is-live { color: var(--sw-fg); font-weight: 600; }
.gr-live.gr-is-live .gr-dot { background: var(--sw-done); }
.gr-live.gr-is-muted { opacity: 0.7; }
.gr-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; display: inline-block; }
.gr-info { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; color: var(--sw-muted); font-size: 13px; }
.gr-info-spacer { flex: 1; }
.gr-count b { color: var(--sw-fg); font-weight: 700; }
.gr-seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 9px; background: #18181b; border: 1px solid var(--sw-border); }
html.light .gr-seg { background: rgba(15, 23, 42, 0.05); }
.gr-seg-btn { border: none; background: transparent; color: var(--sw-muted); font-size: 13px; padding: 3px 11px; border-radius: 6px; }
.gr-seg-btn:hover { color: var(--sw-fg); }
.gr-seg-btn.gr-is-active { background: #2a2a2f; color: var(--sw-fg); font-weight: 600; }
html.light .gr-seg-btn.gr-is-active { background: #ffffff; }
.gr-toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--sw-muted); cursor: pointer; white-space: nowrap; }
.gr-switch { appearance: none; -webkit-appearance: none; margin: 0; width: 26px; height: 15px; border-radius: 999px; background: #3a3a40;
  position: relative; cursor: pointer; flex-shrink: 0; transition: background 0.15s; }
.gr-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: #0f0f11; transition: left 0.15s; }
.gr-switch:checked { background: var(--sw-fg); }
.gr-switch:checked::after { left: 13px; }
.gr-select { appearance: none; -webkit-appearance: none; border: none; background-color: transparent; color: var(--sw-muted); font-size: 13px;
  padding: 2px 22px 2px 4px; cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16' fill='none' stroke='%239b9ba3' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 6 8 10.5 12.5 6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 4px center; }
.gr-select:hover { color: var(--sw-fg); }
.gr-select option { background: #141416; color: var(--sw-fg); }
.gr-actions { display: flex; }
.gr-link { display: inline-flex; align-items: center; gap: 6px; border: none; background: transparent; color: var(--sw-muted); font-size: 12.5px; padding: 2px 0; }
.gr-link:hover { color: var(--sw-fg); }
.gr-canvas { display: flex; flex-direction: column; align-items: center; gap: 10px; min-width: 0; width: 100%; padding: 8px 0; }

/* Honeycomb */
.gr-comb { position: relative; width: min(100%, 240px); aspect-ratio: 100 / 173.2; }
.gr-comb-wide { width: min(100%, 600px); aspect-ratio: 250 / 173.2; }
.gr-hex { position: absolute; width: 100%; height: 50%; }
.gr-comb-wide .gr-hex { width: 40%; }
.gr-slot-up { left: 0; top: 0; }
.gr-slot-coord { left: 0; top: 50%; }
.gr-comb-wide .gr-slot-up { left: 30%; top: 0; }
.gr-comb-wide .gr-slot-coord { left: 30%; top: 50%; }
.gr-slot-ul { left: 0; top: 25%; }
.gr-slot-ur { left: 60%; top: 25%; }
.gr-hex-outline { position: absolute; inset: 1.5%; width: 97%; height: 97%; pointer-events: none; }
.gr-hex-body { position: absolute; inset: 0; box-sizing: border-box; padding: 9% 22% 8%; display: flex; flex-direction: column; align-items: center; overflow: hidden; }
.gr-hex-head { font-size: 13px; font-weight: 700; color: var(--sw-fg); line-height: 1.2; }
.gr-hex-count { font-size: 12px; color: var(--sw-muted); margin-bottom: 6px; }
.gr-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 2px; width: 100%; }
.gr-cell { flex: 0 0 calc((100% - 4px) / 3); display: flex; flex-direction: column; align-items: center; gap: 1px; min-width: 0; }
.gr-more { justify-content: center; min-height: 44px; }
.gr-more-label { font-size: 11px; font-weight: 600; color: var(--sw-muted); }
.gr-avatar { position: relative; display: inline-flex; line-height: 0; }
.gr-avatar > svg { display: block; }
.gr-live-dot { position: absolute; top: 2px; right: -2px; width: 6px; height: 6px; border-radius: 50%; box-shadow: 0 0 0 1.5px var(--sw-bg); }
.gr-handle { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1.2; color: var(--sw-muted); }
.gr-coord-body { justify-content: center; gap: 4px; padding: 10% 18%; }
.gr-coord-name { font-size: 14px; font-weight: 700; color: var(--sw-fg); margin-top: 6px; }
.gr-coord-sub { font-size: 12px; color: var(--sw-muted); }
.gr-empty { padding: 30px 12px; text-align: center; font-size: 12.5px; color: var(--sw-muted); }

/* Mentions */
.gr-svg { display: block; width: 100%; height: auto; font-family: var(--orca-font-sans, system-ui, -apple-system, BlinkMacSystemFont, sans-serif); overflow: visible; }
.gr-node-box { fill: #141416; stroke: #3a3a40; stroke-width: 1; }
html.light .gr-node-box { fill: #ffffff; stroke: rgba(15, 23, 42, 0.2); }
.gr-node-ring { fill: none; stroke: #6b6b73; stroke-width: 1; stroke-dasharray: 2.5 2.5; }
.gr-node.gr-is-retired .gr-node-box { stroke-dasharray: 3 3; }
.gr-node-label { fill: var(--sw-fg); font-size: 12px; font-weight: 700; }
.gr-node.gr-is-retired .gr-node-label { fill: var(--sw-muted); }
.gr-node.gr-is-verifier .gr-node-box { stroke: var(--sw-done); }
.gr-node.gr-is-monitor { opacity: 0.7; }
.gr-edge { fill: none; stroke: #8a8a92; stroke-opacity: 0.55; stroke-linecap: round; }
.gr-edge-label { fill: var(--sw-muted); font-size: 10px; paint-order: stroke; stroke: var(--sw-bg); stroke-width: 3px; stroke-linejoin: round; }
.gr-note { font-size: 12px; color: var(--sw-muted); text-align: center; }
.gr-note-btn { font: inherit; color: var(--sw-fg); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.gr-legend { display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 12.5px; color: var(--sw-muted); padding-top: 6px; }
.gr-legend > span { display: inline-flex; align-items: center; gap: 8px; }
.gr-chip { display: inline-block; padding: 0 7px; border-radius: 999px; background: #26262b; color: var(--sw-fg); font-size: 11.5px; font-weight: 600; }
`

// ---------- GIF frames (Mentions) ----------

const FRAME_CSS =
  '.gr-node-box{fill:#141416;stroke:#3a3a40;stroke-width:1}' +
  '.gr-node-ring{fill:none;stroke:#6b6b73;stroke-width:1;stroke-dasharray:2.5 2.5}' +
  '.gr-node-label{fill:#f4f4f5;font-size:12px;font-weight:700}' +
  '.gr-node.gr-is-hot .gr-node-box{stroke:#ffffff;stroke-width:1.8}' +
  '.gr-edge{fill:none;stroke:#8a8a92;stroke-opacity:.55;stroke-linecap:round}' +
  '.gr-edge-label{fill:#9b9ba3;font-size:10px;paint-order:stroke;stroke:#0a0a0a;stroke-width:3px;stroke-linejoin:round}' +
  'text{font-family:"Segoe UI",system-ui,-apple-system,sans-serif}'

const HOT_MARKER =
  '<marker id="gr-arrow-hot" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">' +
  '<path d="M0.5,0.8 L7,4 L0.5,7.2" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker>'

export interface MentionsFrameLayout {
  workers: SwarmMember[]
  vbH: number
  nodes: NodePos[]
}

/** Fix the node layout from the final state so GIF frames do not jump around. */
export function mentionsFrameLayout(
  finalInput: GraphInput,
  hideInactive: boolean,
  expandAll: boolean,
  showAll = false
): MentionsFrameLayout {
  const last = Math.max(0, finalInput.model.posts.length - 1)
  const edges = expandAll ? expandedEdges(finalInput, last) : finalInput.edges
  const { workers } = selectMentionWorkers(finalInput, edges, hideInactive, showAll)
  const vbH = mentionsVbH(workers.length)
  return { workers, vbH, nodes: layoutNodes(finalInput.model, workers, vbH) }
}

export const GIF_W = 720
export const GIF_H = 440

/** One GIF frame as a standalone SVG (inline styles only; no CSS variables). */
export function renderMentionsFrame(
  input: GraphInput,
  layout: MentionsFrameLayout,
  upto: number,
  title: string,
  expandAll: boolean
): string {
  const { model } = input
  const post = model.posts[upto]
  const edges = expandAll ? expandedEdges(input, upto) : input.edges
  const posByKey = new Map<string, NodePos>(layout.nodes.map((n) => [n.key, n]))
  const hotTargets = new Set<string>()
  if (post) {
    if (model.byKey.has(post.toKey)) hotTargets.add(post.toKey)
    const handleToKey = new Map([model.coordinator, ...model.workers].map((m) => [m.handle.toLowerCase(), m.key] as const))
    for (const h of input.mentioned(post)) {
      const k = handleToKey.get(h.toLowerCase())
      if (k) hotTargets.add(k)
    }
  }
  const isHot = (e: MentionEdge): boolean => !!post && e.fromKey === post.fromKey && hotTargets.has(e.toKey)
  const visible = edges.filter((e) => e.fromKey !== e.toKey && posByKey.has(e.fromKey) && posByKey.has(e.toKey))
  const edgeHtml =
    visible.filter((e) => !isHot(e)).map((e) => renderEdge(e, posByKey)).join('') +
    visible.filter(isHot).map((e) => renderEdge(e, posByKey, true)).join('')
  const silent = silentKeys(input, upto)
  const hotNodes = new Set<string>(post ? [post.fromKey, ...hotTargets] : [])
  const nodeHtml = layout.nodes
    .map((n) => {
      const html = renderNode(n, input.avatarUri, silent.has(n.key))
      return hotNodes.has(n.key) ? html.replace('<g class="gr-node', '<g class="gr-node gr-is-hot') : html
    })
    .join('')

  const total = model.posts.length
  const from = post ? model.byKey.get(post.fromKey)?.handle ?? post.fromLabel : ''
  const to = post ? model.byKey.get(post.toKey)?.handle ?? post.toLabel : ''
  const bodyLine = post ? `${post.subject ? post.subject + ' ' : ''}${post.body}`.replace(/\s+/g, ' ').trim() : ''
  // ~6.6px per char at 12.5px across the 684px line, minus the handles.
  const caption = post ? truncate(bodyLine, Math.max(16, 100 - from.length - to.length - 8)) : ''
  const graphTop = 52
  const graphH = GIF_H - graphTop - 52
  const prog = total > 0 ? ((upto + 1) / total) * GIF_W : 0
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${GIF_W}" height="${GIF_H}" viewBox="0 0 ${GIF_W} ${GIF_H}">` +
    `<style>${FRAME_CSS}</style>` +
    `<rect width="${GIF_W}" height="${GIF_H}" fill="#0a0a0a"/>` +
    `<rect x="0.5" y="0.5" width="${GIF_W - 1}" height="${GIF_H - 1}" rx="10" fill="none" stroke="#26262a"/>` +
    `<text x="18" y="31" fill="#f4f4f5" font-size="15" font-weight="700">${escapeHtml(truncate(title, 60))}</text>` +
    `<text x="${GIF_W - 18}" y="31" fill="#9b9ba3" font-size="12.5" text-anchor="end">${upto + 1} / ${total}${post ? ` · #${post.seq}` : ''}</text>` +
    `<line x1="0" y1="${graphTop - 6}" x2="${GIF_W}" y2="${graphTop - 6}" stroke="#26262a"/>` +
    `<svg x="0" y="${graphTop}" width="${GIF_W}" height="${graphH}" viewBox="-20 -10 ${VBW + 40} ${layout.vbH + 20}" preserveAspectRatio="xMidYMid meet">` +
    `<defs>${ARROW_MARKER}${HOT_MARKER}</defs>` +
    `<g>${edgeHtml}</g><g>${nodeHtml}</g></svg>` +
    `<line x1="0" y1="${GIF_H - 46}" x2="${GIF_W}" y2="${GIF_H - 46}" stroke="#26262a"/>` +
    `<line x1="0" y1="${GIF_H - 46}" x2="${round1(prog)}" y2="${GIF_H - 46}" stroke="#d4d4d8" stroke-width="2"/>` +
    (post
      ? `<text x="18" y="${GIF_H - 19}" font-size="12.5"><tspan fill="#f4f4f5" font-weight="700">@${escapeHtml(from)}</tspan>` +
        `<tspan fill="#9b9ba3"> → @${escapeHtml(to)} · ${escapeHtml(caption)}</tspan></text>`
      : '') +
    '</svg>'
  )
}
