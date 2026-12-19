import type { OrchMessage, PlanLedger, PlanTask, ProviderKind, RunDetail } from '../protocol'
import {
  escapeHtml,
  formatModelShort,
  formatRelativeTime,
  renderFormattedText
} from './format'
import { postTag } from './model'
import type { SwarmMember, SwarmModel } from './types'

export interface ViewDeps {
  avatar: (m: SwarmMember, size: number) => string
  mentioned: (m: OrchMessage) => string[]
  /** Member body colour, used to tint avatar tiles. */
  color?: (m: SwarmMember) => string
}

export interface OverviewUi {
  tasksOpen: boolean
  rulingsOpen: boolean
  /** Inline task list under the Tasks thread. */
  threadTasksOpen?: boolean
  /** Board member filter; selects a team tile. */
  filterKey?: string
}

export interface BoardUi {
  query: string
  filterKey: string
  /** 'all' or a post tag (brief, done, ...). */
  tagFilter: string | 'all'
  menuOpen: boolean
  expanded: Set<string>
}

export interface MembersUi {
  query: string
  retiredOpen: boolean
  expanded: Set<string>
}

const SVG_CHECK_CIRCLE =
  '<svg class="vw-ico vw-ico-ok" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"/><path d="M5.4 8.2 7.1 9.9 10.7 6.3"/></svg>'

const SVG_CHEVRON_RIGHT =
  '<svg class="vw-chev" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'

const SVG_CHEVRON_DOWN =
  '<svg class="vw-chev" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6 8 10.5 12.5 6"/></svg>'

const SVG_SEARCH =
  '<svg class="vw-search-ico" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>'

const SVG_FILTER =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.5h11l-4.2 5v4l-2.6 1.2V8.5Z"/></svg>'

const MONO_FONT = 'var(--orca-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace)'

export const VIEW_STYLES = `
.vw-root { display: flex; flex-direction: column; gap: 12px; min-width: 0; font-size: 13px; color: var(--sw-fg); }
.vw-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; margin-top: 10px; }
.vw-section-lbl { font-size: 14px; font-weight: 700; color: var(--sw-fg); padding: 0; }
.vw-caps-lbl { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--sw-muted); }
.vw-caps-lbl .vw-caps-n { color: var(--sw-faint); margin-left: 4px; }
.vw-card { background: var(--sw-card); border: 1px solid var(--sw-border); border-radius: 12px; padding: 0; min-width: 0; overflow: hidden; }
.vw-btn-reset { appearance: none; border: none; background: transparent; padding: 0; margin: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.vw-ico-ok { color: var(--sw-done); flex-shrink: 0; }
.vw-chev { color: var(--sw-muted); flex-shrink: 0; }

/* Avatar tiles tinted with the member colour */
.vw-av { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: 9px;
  background: color-mix(in srgb, var(--tc, #888) 20%, #141416); border: 1px solid color-mix(in srgb, var(--tc, #888) 30%, #26262a); overflow: hidden; }
html.light .vw-av, html[data-theme="light"] .vw-av { background: color-mix(in srgb, var(--tc, #888) 16%, #ffffff); }
.vw-av.is-sm { border-radius: 6px; }

/* Overview: progress card */
.vw-prog-head { width: 100%; display: flex; align-items: center; gap: 10px; font-size: 14px; padding: 12px 14px; }
.vw-prog-head b { font-weight: 700; }
.vw-prog-title { flex: 1; min-width: 0; color: var(--sw-fg); }
.vw-check { width: 20px; height: 20px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
  background: var(--sw-done-bg); color: var(--sw-done); }
.vw-check.is-sm { width: 16px; height: 16px; }
.vw-check.is-live { background: var(--sw-info-bg); color: var(--sw-info-fg); }
.vw-check.is-failed { background: var(--sw-err-bg); color: var(--sw-err-fg); }
.vw-task-list { border-top: 1px solid var(--sw-border); display: flex; flex-direction: column; }
.vw-task-row { display: flex; align-items: center; gap: 10px; padding: 8px 14px; min-width: 0; border-bottom: 1px solid var(--sw-border); }
.vw-task-row:last-child { border-bottom: none; }
.vw-task-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.vw-task-name { font-size: 13px; font-weight: 650; color: var(--sw-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vw-task-sum { font-size: 12px; color: var(--sw-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vw-task-meta { font-family: ${MONO_FONT}; font-size: 11px; color: var(--sw-muted); white-space: nowrap; flex-shrink: 0; }
.vw-member-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px 2px 4px; border-radius: 999px; background: #222226;
  font-size: 12px; font-weight: 600; color: var(--sw-fg); white-space: nowrap; flex-shrink: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; }
html.light .vw-member-chip { background: rgba(15, 23, 42, 0.07); }
.vw-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: var(--sw-muted); }
.vw-dot.is-done { background: var(--sw-done); }
.vw-dot.is-live { background: var(--sw-info-fg); }
.vw-dot.is-failed { background: var(--sw-err-fg); }

/* Overview: threads */
.vw-thread-list { display: flex; flex-direction: column; gap: 8px; }
.vw-thread { background: var(--sw-card); border: 1px solid var(--sw-border); border-radius: 12px; overflow: hidden; }
.vw-thread-row { width: 100%; display: flex; align-items: center; gap: 10px; padding: 13px 14px; cursor: pointer; }
.vw-thread-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
.vw-thread-name { font-weight: 700; font-size: 14px; white-space: nowrap; }
.vw-thread-status { font-size: 12.5px; color: var(--sw-muted); white-space: nowrap; }
.vw-prog-bar { width: 26px; height: 4px; border-radius: 999px; background: rgba(128, 128, 128, 0.25); overflow: hidden; flex-shrink: 0; }
.vw-prog-fill { height: 100%; border-radius: 999px; background: var(--sw-done); }
.vw-thread-count { font-size: 12.5px; color: var(--sw-muted); white-space: nowrap; }
.vw-thread-body { margin: 0 14px 10px 30px; border-top: 1px solid var(--sw-border); padding-top: 4px; display: flex; flex-direction: column; }
.vw-thread-item { display: flex; align-items: center; gap: 9px; padding: 5px 0; min-width: 0; font-size: 13px; color: var(--sw-muted); }
.vw-thread-item .vw-task-name { font-weight: 400; color: var(--sw-muted); flex: 1; }

/* Overview: the team */
.vw-coord-card { width: 100%; display: flex; align-items: center; gap: 14px; background: var(--sw-card); border: 1px solid var(--sw-border);
  border-radius: 12px; padding: 10px 12px; cursor: pointer; }
.vw-coord-card:hover { background: var(--sw-card-hover); }
.vw-hexbg { width: 72px; height: 72px; border-radius: 10px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
  background-color: #1d1d21; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='41.6' viewBox='0 0 24 41.6'%3E%3Cpath d='M12 0l12 6.93v13.86L12 27.72 0 20.79V6.93zM0 34.66l12 6.94M24 34.66 12 41.6M12 27.72v13.88' fill='none' stroke='%23303036' stroke-width='1'/%3E%3C/svg%3E");
  background-size: 24px 41.6px; }
.vw-coord-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.vw-coord-name { font-weight: 700; font-size: 15px; color: var(--sw-fg); }
.vw-coord-sum { font-size: 13px; color: var(--sw-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vw-team-grid { display: flex; flex-wrap: wrap; gap: 10px; }
.vw-team-tile { width: 52px; display: flex; flex-direction: column; align-items: center; gap: 5px; background: transparent; border: none; padding: 0; cursor: pointer; color: var(--sw-fg); }
.vw-team-tile .vw-av { width: 46px; height: 46px; border-radius: 10px; }
.vw-team-tile.is-selected .vw-av, .vw-team-tile.is-selected .vw-tile-all { outline: 2px solid var(--sw-fg); outline-offset: 0; }
.vw-team-tile .vw-av.is-retired { opacity: 0.55; }
.vw-tile-all { width: 46px; height: 46px; border-radius: 10px; background: #1d1d21; border: 1px solid var(--sw-border);
  display: grid; grid-template-columns: 1fr 1fr; place-items: center; padding: 6px 4px; }
.vw-tile-all > svg:nth-child(3) { grid-column: 1 / span 2; }
.vw-tile-lbl { width: 100%; font-size: 11.5px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--sw-muted); }
.vw-team-tile.is-selected .vw-tile-lbl { color: var(--sw-fg); font-weight: 650; }
.vw-tile-more { font-size: 13px; font-weight: 600; color: var(--sw-muted); }

/* Search & filter bar */
.vw-bar { display: flex; align-items: center; gap: 10px; min-width: 0; }
.vw-search-wrap { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; }
.vw-search-ico { position: absolute; left: 12px; color: var(--sw-muted); pointer-events: none; }
.vw-search { width: 100%; min-width: 0; padding: 8px 12px 8px 34px; border-radius: 10px; border: 1px solid var(--sw-border);
  background: var(--sw-card); color: var(--sw-fg); font-size: 13px; outline: none; }
.vw-search:focus { border-color: #3a3a40; }
.vw-search::placeholder { color: var(--sw-faint); }
.vw-filter-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--sw-border);
  background: var(--sw-card); color: var(--sw-fg); font-size: 12px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.vw-filter-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px;
  border: none; background: transparent; color: var(--sw-muted); flex-shrink: 0; }
.vw-filter-btn:hover, .vw-filter-btn.is-active { color: var(--sw-fg); background: var(--sw-card-hover); }
.vw-menu { display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 10px; border: 1px solid var(--sw-border);
  background: var(--sw-card); max-height: 260px; overflow-y: auto; }
.vw-menu-lbl { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--sw-muted); padding: 4px 6px 2px; }
.vw-menu-item { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 6px; font-size: 12.5px; width: 100%; }
.vw-menu-item:hover { background: var(--sw-card-hover); }
.vw-menu-item.is-active { color: var(--sw-fg); font-weight: 650; background: var(--sw-card-hover); }

/* Names are never tinted by provider */
.vw-prov-coordinator, .vw-prov-claude, .vw-prov-antigravity, .vw-prov-other { color: inherit; }

/* Board posts */
.vw-posts { display: flex; flex-direction: column; }
.vw-post { display: flex; align-items: flex-start; gap: 12px; padding: 12px 6px; border-radius: 10px; cursor: pointer; }
.vw-post:hover { background: rgba(255, 255, 255, 0.025); }
.vw-avatar-unknown { width: 36px; height: 36px; border-radius: 9px; background: #222226; color: var(--sw-muted); display: inline-flex;
  align-items: center; justify-content: center; font-size: 12px; font-weight: 600; flex-shrink: 0; }
.vw-post-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.vw-post-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.vw-post-route { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; color: var(--sw-muted); }
.vw-post-route > .vw-handle:first-child { font-size: 13.5px; font-weight: 700; color: var(--sw-fg); }
.vw-handle { font-weight: 600; }
.vw-post-route .vw-handle + .vw-arrow ~ .vw-handle { font-weight: 400; color: var(--sw-muted); }
.vw-arrow { color: var(--sw-faint); margin: 0 6px; font-size: 11px; }
.vw-post-meta { font-size: 12px; color: var(--sw-faint); white-space: nowrap; flex-shrink: 0; }
.vw-post-body { font-size: 13.5px; line-height: 1.55; color: #d4d4d8; white-space: pre-wrap; word-break: break-word; position: relative; }
html.light .vw-post-body { color: var(--sw-fg); }
.vw-post-body.is-clamped { max-height: calc(1.55em * 8); overflow: hidden;
  -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent); mask-image: linear-gradient(to bottom, #000 70%, transparent); }
.vw-post-body code { font-family: ${MONO_FONT}; font-size: 12px; padding: 1px 5px; border-radius: 4px; background: var(--sw-code-bg); color: var(--sw-code-fg); }
.vw-bullet { display: inline-block; width: 1em; color: var(--sw-muted); }
.vw-tag { color: inherit; }
.vw-subject { font-weight: 650; color: var(--sw-fg); margin-right: 4px; }
.vw-mention { font-weight: 700; color: var(--sw-fg); padding: 0 4px; border-radius: 4px; background: #26262b; }
html.light .vw-mention { background: rgba(15, 23, 42, 0.08); }
.vw-empty { text-align: center; padding: 28px 12px; color: var(--sw-muted); font-size: 12.5px; }

/* Members tab */
.vw-member-list { display: flex; flex-direction: column; gap: 2px; }
.vw-member-row { padding: 10px 10px; border-radius: 12px; cursor: pointer; }
.vw-member-row:hover { background: rgba(255, 255, 255, 0.025); }
.vw-member-row.is-coord { background: var(--sw-card); border: 1px solid var(--sw-border); }
.vw-member-row.is-retired { opacity: 0.6; }
.vw-member-top { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.vw-member-top > .vw-av { width: 46px; height: 46px; border-radius: 10px; }
.vw-member-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding-top: 2px; }
.vw-member-line1 { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.vw-member-line1 > .vw-handle { font-size: 14px; font-weight: 700; color: var(--sw-fg); white-space: nowrap; }
.vw-member-role { font-size: 12.5px; color: var(--sw-muted); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vw-member-side { flex: none; max-width: 42%; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; padding-top: 3px; text-align: right; min-width: 0; }
.vw-member-model { font-family: ${MONO_FONT}; font-size: 11.5px; color: var(--sw-muted); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.vw-member-effort { font-size: 11.5px; color: var(--sw-faint); white-space: nowrap; }
.vw-member-sum { font-size: 13px; color: #c8c8ce; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
html.light .vw-member-sum { color: var(--sw-fg); }
.vw-member-row.is-coord .vw-member-sum { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.vw-member-divider { height: 1px; background: var(--sw-border); margin: 10px 0 4px; }
.vw-member-details { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--sw-border); display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--sw-muted); }
.vw-detail-kv { display: flex; gap: 6px; min-width: 0; }
.vw-detail-k { font-weight: 600; color: var(--sw-fg); flex-shrink: 0; }
.vw-detail-err { color: var(--sw-err-fg); white-space: pre-wrap; word-break: break-word; }
.vw-detail-spec { margin: 2px 0 0; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--sw-border); background: #0f0f11;
  font-family: ${MONO_FONT}; font-size: 11px; line-height: 1.45; color: var(--sw-fg); white-space: pre-wrap; word-break: break-word; max-height: 200px; overflow-y: auto; }
.vw-retired-toggle { width: 100%; display: flex; align-items: center; gap: 6px; padding: 4px 2px; cursor: pointer; }
.vw-task-id { font-family: ${MONO_FONT}; font-size: 11px; color: var(--sw-muted); flex-shrink: 0; }
.vw-chip { display: inline-block; padding: 0 7px; border-radius: 999px; border: 1px solid var(--sw-border); font-size: 10.5px; font-weight: 600;
  color: var(--sw-muted); white-space: nowrap; flex-shrink: 0; }
.vw-chip.is-ok { color: var(--sw-done); border-color: transparent; background: var(--sw-done-bg); }
.vw-chip.is-warn { color: var(--sw-warn-fg); border-color: transparent; background: var(--sw-warn-bg); }
.vw-chip.is-err { color: var(--sw-err-fg); border-color: transparent; background: var(--sw-err-bg); }
.vw-chip.is-coord { color: var(--sw-fg); }
.vw-rulings { padding: 6px 14px 12px 30px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--sw-border); }
.vw-ruling-decision { font-weight: 600; font-size: 13px; }
.vw-ruling-sub { font-size: 12px; color: var(--sw-muted); }
.vw-role-chip { font-size: 10.5px; font-weight: 600; padding: 0 6px; border-radius: 999px; border: 1px solid var(--sw-border); color: var(--sw-muted); margin-right: 6px; }
.vw-role-chip.is-verifier { color: var(--sw-done); }
`

function providerClass(p: ProviderKind): string {
  if (p === 'coordinator') return 'vw-prov-coordinator'
  if (p === 'claude') return 'vw-prov-claude'
  if (p === 'antigravity') return 'vw-prov-antigravity'
  return 'vw-prov-other'
}

/** Avatar on a rounded tile tinted with the member colour. */
function tile(m: SwarmMember, size: number, deps: ViewDeps, extraCls = ''): string {
  const tc = deps.color ? deps.color(m) : '#888888'
  const inner = Math.round(size * 0.86)
  return `<span class="vw-av${extraCls ? ` ${extraCls}` : ''}" style="--tc:${tc};width:${size}px;height:${size}px">${deps.avatar(m, inner)}</span>`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatLocalTime(isoOrSql: string): string {
  if (!isoOrSql) return ''
  const norm = isoOrSql.includes('T') ? isoOrSql : isoOrSql.replace(' ', 'T') + 'Z'
  const ts = Date.parse(norm)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const h = d.getHours()
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}

function renderBodyWithMentions(raw: string, handleMap: Map<string, ProviderKind>): string {
  // "- item" / "* item" lines become bullets.
  const html = renderFormattedText(raw).replace(/(^|\n)[ \t]*[-*][ \t]+/g, '$1<span class="vw-bullet">•</span>')
  if (handleMap.size === 0) return html
  const parts = html.split(/(<code>[\s\S]*?<\/code>)/g)
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      return part.replace(/(^|[^A-Za-z0-9_-])@([a-z0-9][a-z0-9-]*)/g, (full, lead: string, handle: string) => {
        const prov = handleMap.get(handle.toLowerCase())
        if (!prov) return full
        return `${lead}<span class="vw-mention ${providerClass(prov)}">@${handle}</span>`
      })
    })
    .join('')
}

function buildHandleMap(model: SwarmModel): Map<string, ProviderKind> {
  const map = new Map<string, ProviderKind>()
  map.set(model.coordinator.handle.toLowerCase(), model.coordinator.provider)
  for (const w of model.workers) {
    map.set(w.handle.toLowerCase(), w.provider)
  }
  return map
}

const TAG_ORDER = ['brief', 'progress', 'done', 'verify', 'fix', 'stall', 'ruling', 'question', 'peer']

function tagClass(tag: string, body: string): string {
  switch (tag) {
    case 'brief':
    case 'peer':
      return 'is-info'
    case 'done':
      return 'is-ok'
    case 'verify': {
      const b = body.trimStart().toUpperCase()
      return b.startsWith('PASS') ? 'is-ok' : b.startsWith('FAIL') ? 'is-err' : 'is-info'
    }
    case 'fix':
    case 'question':
      return 'is-warn'
    case 'stall':
      return 'is-err'
    case 'ruling':
      return 'is-coord'
    default:
      return 'is-muted'
  }
}

function renderTypeTag(msg: OrchMessage): string {
  const tag = postTag(msg)
  if (!tag) return ''
  return `<span class="vw-tag ${tagClass(tag, msg.body)}">[${escapeHtml(tag)}]</span> `
}

function stripLeadingTag(subject: string | null): string {
  return (subject ?? '').replace(/^\s*\[[a-z]+\]\s*/i, '').trim()
}

function renderPostRow(
  msg: OrchMessage,
  model: SwarmModel,
  handleMap: Map<string, ProviderKind>,
  expanded: boolean,
  deps: ViewDeps
): string {
  const sender = model.byKey.get(msg.fromKey)
  const avatarHtml = sender
    ? tile(sender, 36, deps)
    : `<span class="vw-avatar-unknown">${escapeHtml((msg.fromLabel || '?').slice(0, 1).toUpperCase())}</span>`

  const mentionedHandles = deps.mentioned(msg)
  const fromName = sender ? sender.handle : msg.fromLabel
  const toName = model.byKey.get(msg.toKey)?.handle ?? msg.toLabel
  const recipients = mentionedHandles.length > 0 ? mentionedHandles : [toName]
  const recipHtml = recipients
    .map((h) => `<span class="vw-recip">@${escapeHtml(h)}</span>`)
    .join(', ')

  const timeStr = formatLocalTime(msg.createdAt)
  const metaRight = timeStr ? `#${msg.seq} · ${timeStr}` : `#${msg.seq}`

  const tagHtml = renderTypeTag(msg)
  const subjText = stripLeadingTag(msg.subject)
  const subjHtml = subjText ? `<span class="vw-subject">${escapeHtml(subjText)}</span>` : ''
  const bodyHtml = renderBodyWithMentions(msg.body, handleMap)
  const bodyCls = expanded ? 'vw-post-body' : 'vw-post-body is-clamped'

  return `
    <div class="vw-post" data-vw-msg="${escapeHtml(msg.id)}">
      ${avatarHtml}
      <div class="vw-post-main">
        <div class="vw-post-head">
          <div class="vw-post-route">
            <span class="vw-handle ${providerClass(msg.fromProvider)}">@${escapeHtml(fromName)}</span><span class="vw-arrow">→</span>${recipHtml}
          </div>
          <span class="vw-post-meta" title="${escapeHtml(msg.createdAt)}">${escapeHtml(metaRight)}</span>
        </div>
        <div class="${bodyCls}">${tagHtml}${subjHtml}${bodyHtml}</div>
      </div>
    </div>
  `
}

interface TaskRowSummary {
  taskId: string
  title: string
  summary: string
  memberKey: string | null
  status: 'done' | 'live' | 'failed'
}

function summarizeTasks(run: RunDetail): TaskRowSummary[] {
  const byTask = new Map<string, RunDetail['workers']>()
  for (const w of run.workers) {
    const list = byTask.get(w.taskId)
    if (list) list.push(w)
    else byTask.set(w.taskId, [w])
  }
  const rows: TaskRowSummary[] = []
  for (const [taskId, list] of byTask) {
    const sorted = [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    const newest = sorted[0]
    const hasDone = list.some((w) => w.phase === 'succeeded')
    const hasLive = list.some((w) => w.phase !== 'succeeded' && w.phase !== 'failed')
    const status: 'done' | 'live' | 'failed' = hasDone ? 'done' : hasLive ? 'live' : 'failed'
    const pick = list.find((w) => w.phase === 'succeeded') ?? newest
    rows.push({
      taskId,
      title: newest.title || taskId,
      summary: readableSummary(pick.resultSummary || pick.progressNote || pick.lastError || ''),
      memberKey: pick.dispatchId,
      status
    })
  }
  return rows
}

/** First readable line of a worker summary; worker reports sometimes arrive as JSON. */
function readableSummary(raw: string): string {
  let text = raw.trim()
  if (text.startsWith('{')) {
    try {
      const j = JSON.parse(text) as Record<string, unknown>
      const v = ['summary', 'message', 'text', 'result', 'body'].map((k) => j[k]).find((x) => typeof x === 'string' && x.trim())
      text = typeof v === 'string' ? v : typeof j.outcome === 'string' ? `Outcome: ${j.outcome}` : ''
    } catch {
      // not JSON after all
    }
  }
  return text.split('\n').find((l) => l.trim()) ?? ''
}

function reviewChip(t: PlanTask): string {
  const r = t.review
  if (!r || r === 'n/a') return ''
  const cls = r === 'approved' || r === 'trusted' ? 'is-ok' : r === 'changes' ? 'is-err' : r === 'pending' ? 'is-warn' : ''
  return `<span class="vw-chip ${cls}">${escapeHtml(r)}</span>`
}

function planStatusOf(status: PlanTask['status']): 'done' | 'live' | 'failed' | 'idle' {
  if (status === 'done') return 'done'
  if (status === 'failed') return 'failed'
  if (status === 'working' || status === 'review' || status === 'fixing' || status === 'queued') return 'live'
  return 'idle'
}

const SVG_CHECK_SM =
  '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 8.4 6.8 11 11.8 5.6"/></svg>'

const SVG_CHEVRON_UP =
  '<svg class="vw-chev" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10 8 5.5 12.5 10"/></svg>'

/** Status marker: green check for done, coloured dot otherwise. */
function statusMark(status: 'done' | 'live' | 'failed' | 'idle', small = true): string {
  if (status === 'done') return `<span class="vw-check${small ? ' is-sm' : ''}">${SVG_CHECK_SM}</span>`
  return `<span class="vw-dot ${status === 'idle' ? '' : `is-${status}`}" style="margin:0 4.5px"></span>`
}

function memberChip(m: SwarmMember | undefined, fallback: string, deps: ViewDeps): string {
  if (!m) return fallback ? `<span class="vw-member-chip">${escapeHtml(fallback)}</span>` : ''
  return `<span class="vw-member-chip" title="@${escapeHtml(m.handle)}">${tile(m, 18, deps, 'is-sm')}${escapeHtml(m.handle)}</span>`
}

interface OverviewTaskRow {
  title: string
  summary: string
  status: 'done' | 'live' | 'failed' | 'idle'
  member: SwarmMember | undefined
  fallback: string
  extra: string
}

export function renderOverview(
  model: SwarmModel,
  run: RunDetail,
  plan: PlanLedger | null,
  ui: OverviewUi,
  deps: ViewDeps
): string {
  const planTasks = plan?.tasks ?? []
  const usePlan = planTasks.length > 0
  const tasks = usePlan
    ? {
        total: planTasks.length,
        done: planTasks.filter((t) => t.status === 'done').length,
        active: planTasks.filter((t) => ['working', 'review', 'fixing', 'queued'].includes(t.status)).length,
        failed: planTasks.filter((t) => t.status === 'failed').length
      }
    : model.tasks

  const byHandle = new Map<string, SwarmMember>()
  for (const w of model.workers) byHandle.set(w.handle.toLowerCase(), w)
  const rows: OverviewTaskRow[] = usePlan
    ? planTasks.map((t) => ({
        title: t.title,
        summary: [t.id, t.taskClass].filter(Boolean).join(' · '),
        status: planStatusOf(t.status),
        member: byHandle.get(t.handle.toLowerCase()),
        fallback: t.handle,
        extra: reviewChip(t)
      }))
    : summarizeTasks(run).map((t) => {
        const m = t.memberKey ? model.byKey.get(t.memberKey) : undefined
        return {
          title: m?.shortTitle || t.title,
          summary: m?.lastPostSummary || t.summary,
          status: t.status,
          member: m,
          fallback: '',
          extra: ''
        }
      })

  const taskListHtml = ui.tasksOpen && rows.length > 0
    ? `<div class="vw-task-list">${rows
        .map(
          (r) => `
            <div class="vw-task-row">
              ${statusMark(r.status)}
              <div class="vw-task-text">
                <span class="vw-task-name" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</span>
                ${r.summary ? `<span class="vw-task-sum" title="${escapeHtml(r.summary)}">${escapeHtml(r.summary)}</span>` : ''}
              </div>
              ${r.extra}
              ${memberChip(r.member, r.fallback, deps)}
            </div>`
        )
        .join('')}</div>`
    : ''

  const allDone = tasks.total > 0 && tasks.done === tasks.total
  const progressCard = `
    <div class="vw-card">
      <button type="button" class="vw-btn-reset vw-prog-head" data-vw-act="toggle-tasks">
        <span class="vw-check${allDone ? '' : tasks.failed > 0 && tasks.active === 0 ? ' is-failed' : tasks.done === tasks.total ? '' : ' is-live'}">${SVG_CHECK_SM}</span>
        <span class="vw-prog-title"><b>${tasks.done}</b> of <b>${tasks.total}</b> tasks done</span>
        ${ui.tasksOpen ? SVG_CHEVRON_UP : SVG_CHEVRON_DOWN}
      </button>
      ${taskListHtml}
    </div>
  `

  // Threads
  const pctDone = tasks.total > 0 ? Math.round((tasks.done / tasks.total) * 100) : 0
  const taskState: { label: string; cls: string } =
    tasks.active > 0
      ? { label: 'Active', cls: 'is-live' }
      : tasks.failed > 0
        ? { label: 'Failed', cls: 'is-failed' }
        : { label: 'Done', cls: 'is-done' }

  const openQ = run.questions.filter((q) => q.status === 'open')
  const answeredQ = run.questions.filter((q) => q.status === 'answered')

  const threadItems = ui.threadTasksOpen
    ? `<div class="vw-thread-body">${rows
        .map(
          (r) => `
            <div class="vw-thread-item">
              ${statusMark(r.status)}
              <span class="vw-task-name" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</span>
              ${memberChip(r.member, r.fallback, deps)}
            </div>`
        )
        .join('')}</div>`
    : ''

  const tasksThread = `
    <div class="vw-thread">
      <button type="button" class="vw-btn-reset vw-thread-row" data-vw-act="toggle-thread-tasks">
        <div class="vw-thread-main">
          <span class="vw-dot ${taskState.cls}"></span>
          <span class="vw-thread-name">Tasks</span>
          <span class="vw-thread-status">${taskState.label}</span>
        </div>
        <div class="vw-prog-bar"><div class="vw-prog-fill" style="width:${pctDone}%"></div></div>
        <span class="vw-thread-count">${tasks.done}/${tasks.total}</span>
        ${ui.threadTasksOpen ? SVG_CHEVRON_DOWN : SVG_CHEVRON_RIGHT}
      </button>
      ${threadItems}
    </div>`

  const rulings = plan?.rulings ?? []
  const rulingsThread =
    rulings.length > 0
      ? `
        <div class="vw-thread">
          <button type="button" class="vw-btn-reset vw-thread-row" data-vw-act="toggle-rulings">
            <div class="vw-thread-main">
              <span class="vw-dot is-live"></span>
              <span class="vw-thread-name">Rulings</span>
              <span class="vw-thread-status">${rulings.length}</span>
            </div>
            ${ui.rulingsOpen ? SVG_CHEVRON_DOWN : SVG_CHEVRON_RIGHT}
          </button>
          ${
            ui.rulingsOpen
              ? `<div class="vw-rulings">${rulings
                  .map(
                    (r) => `
                      <div>
                        <div class="vw-ruling-decision">${escapeHtml(r.decision)}</div>
                        ${r.why ? `<div class="vw-ruling-sub">${escapeHtml(r.why)}</div>` : ''}
                        ${r.cost ? `<div class="vw-ruling-sub">${escapeHtml(r.cost)}</div>` : ''}
                      </div>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>`
      : ''

  const questionsThread =
    run.questions.length > 0
      ? `
        <div class="vw-thread">
          <button type="button" class="vw-btn-reset vw-thread-row" data-vw-tab="board">
            <div class="vw-thread-main">
              <span class="vw-dot ${openQ.length > 0 ? 'is-failed' : 'is-done'}"></span>
              <span class="vw-thread-name">Questions</span>
              <span class="vw-thread-status">${openQ.length} open · ${answeredQ.length} answered</span>
            </div>
            ${SVG_CHEVRON_RIGHT}
          </button>
        </div>`
      : ''

  const threadsSection = `
    <div class="vw-section">
      <div class="vw-section-lbl">Threads</div>
      <div class="vw-thread-list">${tasksThread}${rulingsThread}${questionsThread}</div>
    </div>
  `

  // The team
  const selected = ui.filterKey ?? 'all'
  const collage = model.workers.slice(0, 3).map((w) => deps.avatar(w, 18)).join('')
  const TEAM_TILE_CAP = 11
  const shownWorkers = model.workers.slice(0, TEAM_TILE_CAP)
  const hiddenCount = model.workers.length - shownWorkers.length
  const moreTileHtml =
    hiddenCount > 0
      ? `
        <button type="button" class="vw-team-tile" data-vw-tab="members" title="Show all members">
          <span class="vw-tile-all" style="display:flex;justify-content:center"><span class="vw-tile-more">+${hiddenCount}</span></span>
          <span class="vw-tile-lbl">more</span>
        </button>`
      : ''
  const workerTilesHtml = shownWorkers
    .map(
      (w) => `
        <button type="button" class="vw-team-tile${selected === w.key ? ' is-selected' : ''}" data-vw-filter="${escapeHtml(w.key)}" title="@${escapeHtml(w.handle)} · ${escapeHtml(w.label)}">
          ${tile(w, 46, deps, w.retired ? 'is-retired' : '')}
          <span class="vw-tile-lbl">@${escapeHtml(w.handle)}</span>
        </button>`
    )
    .join('')

  const teamSection = `
    <div class="vw-section">
      <div class="vw-section-lbl">The team</div>
      <button type="button" class="vw-btn-reset vw-coord-card" data-vw-filter="${escapeHtml(model.coordinator.key)}">
        <span class="vw-hexbg">${deps.avatar(model.coordinator, 64)}</span>
        <div class="vw-coord-info">
          <div class="vw-coord-name">Coordinator</div>
          ${model.coordinator.lastPostSummary ? `<div class="vw-coord-sum">${escapeHtml(model.coordinator.lastPostSummary)}</div>` : ''}
        </div>
      </button>
      <div class="vw-team-grid">
        <button type="button" class="vw-team-tile${selected === 'all' ? ' is-selected' : ''}" data-vw-filter="all" title="All members">
          <span class="vw-tile-all">${collage}</span>
          <span class="vw-tile-lbl">All</span>
        </button>
        ${workerTilesHtml}${moreTileHtml}
      </div>
    </div>
  `

  // Open questions at the bottom
  let openQuestionsHtml = ''
  if (openQ.length > 0) {
    const handleMap = buildHandleMap(model)
    const qPosts = openQ
      .map((q) => model.posts.find((m) => m.id === q.messageId))
      .filter((m): m is OrchMessage => Boolean(m))
    if (qPosts.length > 0) {
      openQuestionsHtml = `
        <div class="vw-section">
          <div class="vw-section-lbl">Open questions (${qPosts.length})</div>
          <div class="vw-posts">
            ${qPosts.map((m) => renderPostRow(m, model, handleMap, false, deps)).join('')}
          </div>
        </div>
      `
    }
  }

  return `<div class="vw-root">${progressCard}${threadsSection}${teamSection}${openQuestionsHtml}</div>`
}

export function renderBoard(model: SwarmModel, ui: BoardUi, deps: ViewDeps): string {
  const q = ui.query.trim().toLowerCase()
  const filtered = model.posts.filter((m) => {
    if (ui.filterKey !== 'all' && m.fromKey !== ui.filterKey && m.toKey !== ui.filterKey) {
      return false
    }
    if (ui.tagFilter !== 'all' && postTag(m) !== ui.tagFilter) return false
    if (q) {
      const from = model.byKey.get(m.fromKey)?.handle ?? m.fromLabel
      const to = model.byKey.get(m.toKey)?.handle ?? m.toLabel
      const hay = `@${from} @${to} ${m.subject || ''} ${m.body} #${m.seq}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  let filterChipHtml = ''
  if (ui.filterKey !== 'all') {
    const activeMember = model.byKey.get(ui.filterKey)
    const label = activeMember ? `@${activeMember.handle}` : ui.filterKey
    filterChipHtml = `<button type="button" class="vw-filter-chip" data-vw-act="clear-filter" title="Clear filter">${escapeHtml(label)} ×</button>`
  }

  if (ui.tagFilter !== 'all') {
    filterChipHtml += `<button type="button" class="vw-filter-chip" data-vw-tag="all" title="Clear tag filter">[${escapeHtml(ui.tagFilter)}] ×</button>`
  }

  const usedTags = new Set<string>()
  for (const m of model.posts) {
    const t = postTag(m)
    if (t) usedTags.add(t)
  }
  const tagList = TAG_ORDER.filter((t) => usedTags.has(t))
  const menuHtml = ui.menuOpen
    ? `<div class="vw-menu">
        <div class="vw-menu-lbl">Member</div>
        <button type="button" class="vw-btn-reset vw-menu-item${ui.filterKey === 'all' ? ' is-active' : ''}" data-vw-filter="all">All members</button>
        ${[model.coordinator, ...model.workers]
          .map(
            (m) =>
              `<button type="button" class="vw-btn-reset vw-menu-item${ui.filterKey === m.key ? ' is-active' : ''}" data-vw-filter="${escapeHtml(m.key)}">@${escapeHtml(m.handle)}</button>`
          )
          .join('')}
        <div class="vw-menu-lbl">Tag</div>
        <button type="button" class="vw-btn-reset vw-menu-item${ui.tagFilter === 'all' ? ' is-active' : ''}" data-vw-tag="all">All tags</button>
        ${tagList
          .map(
            (t) =>
              `<button type="button" class="vw-btn-reset vw-menu-item${ui.tagFilter === t ? ' is-active' : ''}" data-vw-tag="${escapeHtml(t)}">[${escapeHtml(t)}]</button>`
          )
          .join('')}
      </div>`
    : ''

  const handleMap = buildHandleMap(model)
  const listHtml =
    filtered.length > 0
      ? `<div class="vw-posts">${filtered
          .map((m) => renderPostRow(m, model, handleMap, ui.expanded.has(m.id), deps))
          .join('')}</div>`
      : '<div class="vw-empty">No posts match.</div>'

  return `
    <div class="vw-root">
      <div class="vw-bar">
        <div class="vw-search-wrap">
          ${SVG_SEARCH}
          <input id="vwBoardSearch" class="vw-search" type="text" placeholder="Search" value="${escapeHtml(ui.query)}" />
        </div>
        ${filterChipHtml}
        <button type="button" class="vw-btn-reset vw-filter-btn${ui.menuOpen || ui.filterKey !== 'all' || ui.tagFilter !== 'all' ? ' is-active' : ''}" data-vw-act="toggle-board-menu" title="Filter">${SVG_FILTER}</button>
      </div>
      ${menuHtml}
      ${listHtml}
    </div>
  `
}

/** Model id without its provider route ("nvidia/qwen/qwen4-35b-a3b" -> "qwen4-35b-a3b"). */
function shortModel(m: SwarmMember): string {
  if (!m.model) return m.agent
  const parts = m.model.split('/')
  return parts[parts.length - 1].replace(/:free$/, '') || m.model
}

function renderMemberRow(m: SwarmMember, expanded: boolean, deps: ViewDeps): string {
  const retiredCls = (m.retired ? ' is-retired' : '') + (m.role === 'coordinator' ? ' is-coord' : '')
  const roleText = m.role === 'coordinator' ? 'Coordinator' : m.shortTitle || m.label
  const roleChip =
    m.swarmRole === 'verifier'
      ? '<span class="vw-role-chip is-verifier">Verifier</span>'
      : m.swarmRole === 'monitor'
        ? '<span class="vw-role-chip">Monitor</span>'
        : ''
  const seqStr = m.lastPostSeq != null ? `#${m.lastPostSeq}` : ''
  const isCoord = m.role === 'coordinator'
  const effortStr = m.effort || (m.model ? 'default' : '')
  const sideHtml = isCoord
    ? ''
    : `<div class="vw-member-side">
          <span class="vw-member-model" title="${escapeHtml(m.model ? `${m.model} (${m.agent})` : m.agent)}">${escapeHtml(shortModel(m))}</span>
          <span class="vw-member-effort">${escapeHtml([effortStr, seqStr].filter(Boolean).join(' · '))}</span>
        </div>`

  let detailsHtml = ''
  if (expanded && m.worker) {
    const w = m.worker
    const worktree = w.worktreeName || w.worktreeId || ''
    const created = formatRelativeTime(w.createdAt)
    const specTrim = w.spec ? w.spec.slice(0, 1200) : ''
    detailsHtml = `
      <div class="vw-member-details">
        ${worktree ? `<div class="vw-detail-kv"><span class="vw-detail-k">Worktree</span><span>${escapeHtml(worktree)}</span></div>` : ''}
        ${created ? `<div class="vw-detail-kv"><span class="vw-detail-k">Created</span><span>${escapeHtml(created)}</span></div>` : ''}
        ${w.progressNote ? `<div class="vw-detail-kv"><span class="vw-detail-k">Progress</span><span>${escapeHtml(w.progressNote)}</span></div>` : ''}
        ${w.lastError ? `<div class="vw-detail-kv"><span class="vw-detail-k">Error</span><span class="vw-detail-err">${escapeHtml(w.lastError)}</span></div>` : ''}
        ${w.resultSummary ? `<div class="vw-detail-kv"><span class="vw-detail-k">Result</span><span>${escapeHtml(w.resultSummary)}</span></div>` : ''}
        ${specTrim ? `<pre class="vw-detail-spec">${escapeHtml(specTrim)}</pre>` : ''}
      </div>
    `
  }

  return `
    <div class="vw-member-row${retiredCls}" data-vw-member="${escapeHtml(m.key)}">
      <div class="vw-member-top">
        ${tile(m, 46, deps)}
        <div class="vw-member-body">
          <div class="vw-member-line1">
            <span class="vw-handle">@${escapeHtml(m.handle)}</span>
            <span class="vw-member-role" title="${escapeHtml(roleText)}">${roleChip}${escapeHtml(roleText)}</span>
          </div>
          ${m.lastPostSummary ? `<div class="vw-member-sum" title="${escapeHtml(m.lastPostSummary)}">${escapeHtml(m.lastPostSummary)}</div>` : ''}
        </div>
        ${sideHtml}
      </div>
      ${detailsHtml}
    </div>
  `
}

export function renderMembers(model: SwarmModel, ui: MembersUi, deps: ViewDeps): string {
  const q = ui.query.trim().toLowerCase()
  const matches = (m: SwarmMember): boolean => {
    if (!q) return true
    const hay = `${m.handle} ${m.label} ${m.agent} ${m.model || ''}`.toLowerCase()
    return hay.includes(q)
  }

  const showCoord = matches(model.coordinator)
  const liveWorkers = model.workers.filter((w) => !w.retired && matches(w))
  const retiredWorkers = model.workers.filter((w) => w.retired && matches(w))

  const coordHtml = showCoord
    ? renderMemberRow(model.coordinator, ui.expanded.has(model.coordinator.key), deps)
    : ''

  const teamHtml =
    liveWorkers.length > 0 || !q
      ? `
        <div class="vw-section">
          <div class="vw-member-divider"></div>
          <div class="vw-caps-lbl">Team<span class="vw-caps-n">${liveWorkers.length}</span></div>
          <div class="vw-member-list">
            ${
              liveWorkers.length > 0
                ? liveWorkers.map((w) => renderMemberRow(w, ui.expanded.has(w.key), deps)).join('')
                : '<div class="vw-empty">No active members match.</div>'
            }
          </div>
        </div>
      `
      : ''

  const retiredHtml =
    retiredWorkers.length > 0
      ? `
        <div class="vw-section">
          <button type="button" class="vw-btn-reset vw-retired-toggle" data-vw-act="toggle-retired">
            ${ui.retiredOpen ? SVG_CHEVRON_DOWN : SVG_CHEVRON_RIGHT}
            <span class="vw-caps-lbl">Retired<span class="vw-caps-n">${retiredWorkers.length}</span></span>
          </button>
          ${
            ui.retiredOpen
              ? `<div class="vw-member-list">${retiredWorkers
                  .map((w) => renderMemberRow(w, ui.expanded.has(w.key), deps))
                  .join('')}</div>`
              : ''
          }
        </div>
      `
      : ''

  const emptyHtml =
    q && !showCoord && liveWorkers.length === 0 && retiredWorkers.length === 0
      ? '<div class="vw-empty">No members match.</div>'
      : ''

  return `
    <div class="vw-root">
      <div class="vw-bar">
        <div class="vw-search-wrap">
          ${SVG_SEARCH}
          <input id="vwMembersSearch" class="vw-search" type="text" placeholder="Search members" value="${escapeHtml(ui.query)}" />
        </div>
      </div>
      <div class="vw-member-list">${coordHtml}</div>
      ${teamHtml}
      ${retiredHtml}
      ${emptyHtml}
    </div>
  `
}
