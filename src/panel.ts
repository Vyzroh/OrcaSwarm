import type {
  OrchMessage,
  OrchSnapshot,
  ProviderKind,
  RunDetail,
  RunSummary,
  WorkerMember,
  WorkerPhase
} from './protocol'
import {
  escapeHtml,
  formatModelShort,
  formatRelativeTime,
  messageTypeBadge,
  phaseBadge,
  providerBadgeClass,
  renderFormattedText,
  workerSortRank
} from './ui/format'
import { AVATAR_STYLES, avatarDataUri, memberColor, renderAvatar } from './ui/avatars'
import { GIF_H, GIF_W, GRAPH_STYLES, mentionsFrameLayout, renderGraph, renderMentionsFrame } from './ui/graph'
import { buildPalette, GifEncoder } from './ui/gif'
import { buildHiveGroups, buildMentionEdges, buildSwarmModel, mentionedHandles } from './ui/model'
import type { SwarmModel } from './ui/types'
import { renderBoard, renderMembers, renderOverview, VIEW_STYLES, type ViewDeps } from './ui/views'

type PanelTab = 'overview' | 'board' | 'members' | 'graph'

interface UiState {
  snapshot: OrchSnapshot | null
  model: SwarmModel | null
  loading: boolean
  refreshing: boolean
  error: string | null
  activeTab: PanelTab
  boardFilterKey: string
  boardQuery: string
  boardTagFilter: string
  boardMenuOpen: boolean
  rulingsOpen: boolean
  runsMenuOpen: boolean
  runsSearch: string
  graphExpandAll: boolean
  graphPacing: 'even' | 'real'
  graphSpeed: 1 | 2 | 4
  membersQuery: string
  autoScroll: boolean
  expandedMsgs: Set<string>
  expandedMembers: Set<string>
  tasksOpen: boolean
  threadTasksOpen: boolean
  retiredOpen: boolean
  graphView: 'hive' | 'mentions'
  graphUpto: number | null
  graphHideInactive: boolean
  graphShowAll: boolean
  playTimer: ReturnType<typeof setTimeout> | null
  editingTitle: boolean
  lastRunId: string | null
  lastMsgCount: number
}

const SVG_REFRESH =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 3.5v3.25h-3.25"/><path d="M2.5 12.5V9.25h3.25"/><path d="M3.3 6.2a5 5 0 0 1 8.5-1.7l1.7 1.7"/><path d="M12.7 9.8a5 5 0 0 1-8.5 1.7L2.5 9.8"/></svg>'

const SVG_EDIT =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3 8-8Z"/></svg>'

const SVG_COPY =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5"/></svg>'

const STYLES = `
:root {
  color-scheme: dark;
  --sw-bg: #0a0a0a;
  --sw-card: #141416;
  --sw-card-hover: #1a1a1d;
  --sw-border: #26262a;
  --sw-fg: #f4f4f5;
  --sw-muted: #9b9ba3;
  --sw-faint: #6b6b73;
  --sw-done: #7fb069;
  --sw-done-bg: rgba(127, 176, 105, 0.16);
  --sw-code-bg: #1c1d22;
  --sw-code-fg: #a9c1ee;
  --sw-col: 780px;
  --sw-coord-bg: rgba(167, 139, 250, 0.15);
  --sw-coord-fg: #c4b5fd;
  --sw-coord-bd: rgba(167, 139, 250, 0.35);
  --sw-claude-bg: rgba(245, 158, 11, 0.14);
  --sw-claude-fg: #fbbf24;
  --sw-claude-bd: rgba(245, 158, 11, 0.34);
  --sw-gemini-bg: rgba(56, 189, 248, 0.14);
  --sw-gemini-fg: #38bdf8;
  --sw-gemini-bd: rgba(56, 189, 248, 0.34);
  --sw-ok-bg: rgba(34, 197, 94, 0.15);
  --sw-ok-fg: #7fb069;
  --sw-ok-bd: rgba(34, 197, 94, 0.35);
  --sw-warn-bg: rgba(245, 158, 11, 0.15);
  --sw-warn-fg: #fbbf24;
  --sw-warn-bd: rgba(245, 158, 11, 0.35);
  --sw-err-bg: rgba(239, 68, 68, 0.15);
  --sw-err-fg: #f87171;
  --sw-err-bd: rgba(239, 68, 68, 0.35);
  --sw-info-bg: rgba(59, 130, 246, 0.15);
  --sw-info-fg: #60a5fa;
  --sw-info-bd: rgba(59, 130, 246, 0.35);
}

html.light, html[data-theme="light"] {
  color-scheme: light;
  --sw-bg: var(--orca-background, #ffffff);
  --sw-card: var(--orca-card, rgba(15, 23, 42, 0.03));
  --sw-card-hover: rgba(15, 23, 42, 0.055);
  --sw-border: var(--orca-border, rgba(15, 23, 42, 0.12));
  --sw-fg: var(--orca-foreground, #111827);
  --sw-muted: var(--orca-muted-foreground, #6b7280);
  --sw-faint: #9ca3af;
  --sw-done: #4d8a35;
  --sw-done-bg: rgba(77, 138, 53, 0.12);
  --sw-code-bg: rgba(15, 23, 42, 0.06);
  --sw-code-fg: #1d4ed8;
  --sw-coord-bg: rgba(124, 58, 237, 0.1);
  --sw-coord-fg: #6d28d9;
  --sw-coord-bd: rgba(124, 58, 237, 0.28);
  --sw-claude-bg: rgba(217, 119, 6, 0.1);
  --sw-claude-fg: #b45309;
  --sw-claude-bd: rgba(217, 119, 6, 0.28);
  --sw-gemini-bg: rgba(2, 132, 199, 0.1);
  --sw-gemini-fg: #0369a1;
  --sw-gemini-bd: rgba(2, 132, 199, 0.28);
  --sw-ok-bg: rgba(22, 163, 74, 0.1);
  --sw-ok-fg: #15803d;
  --sw-ok-bd: rgba(22, 163, 74, 0.28);
  --sw-warn-bg: rgba(217, 119, 6, 0.1);
  --sw-warn-fg: #b45309;
  --sw-warn-bd: rgba(217, 119, 6, 0.28);
  --sw-err-bg: rgba(220, 38, 38, 0.1);
  --sw-err-fg: #dc2626;
  --sw-err-bd: rgba(220, 38, 38, 0.28);
  --sw-info-bg: rgba(37, 99, 235, 0.1);
  --sw-info-fg: #1d4ed8;
  --sw-info-bd: rgba(37, 99, 235, 0.28);
}

*, *::before, *::after { box-sizing: border-box; }

html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: var(--sw-bg);
  color: var(--sw-fg);
  font-family: var(--orca-font-sans, system-ui, -apple-system, BlinkMacSystemFont, sans-serif);
  font-size: 13px;
  line-height: 1.5;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }

.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100%;
  min-width: 0;
}

.header {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  max-width: calc(var(--sw-col) + 32px);
  margin: 0 auto;
  padding: 14px 16px 4px;
  flex-shrink: 0;
  position: relative;
}

.header-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.title {
  font-weight: 700;
  font-size: 15px;
  letter-spacing: -0.01em;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 0 1 auto;
  cursor: pointer;
}

.header-spacer { flex: 1; }

.title-input {
  flex: 1;
  min-width: 0;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--sw-info-bd);
  background: var(--sw-card);
  color: var(--sw-fg);
  font-weight: 600;
  font-size: 12.5px;
  outline: none;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 7px;
  border-radius: 6px;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  color: var(--sw-muted);
  font-size: 11px;
  white-space: nowrap;
}

.icon-btn:hover { color: var(--sw-fg); background: var(--sw-card-hover); }
.icon-btn.is-active { color: var(--sw-info-fg); border-color: var(--sw-info-bd); background: var(--sw-info-bg); }

.run-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.runs-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 220px;
  overflow-y: auto;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
}

.run-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  text-align: left;
  font-size: 11.5px;
}
.run-item:hover { background: var(--sw-card-hover); }
.run-item.is-selected { color: var(--sw-info-fg); font-weight: 600; }
.run-item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run-item-meta { color: var(--sw-muted); font-size: 10.5px; white-space: nowrap; font-weight: 400; }

.runs-search {
  width: 100%;
  box-sizing: border-box;
  margin-top: 6px;
  padding: 5px 8px;
  border: 1px solid var(--sw-border);
  border-radius: 7px;
  background: var(--sw-card);
  color: var(--sw-fg);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.runs-search:focus { border-color: var(--sw-info-bd); }
.runs-search::placeholder { color: var(--sw-muted); }

.section-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--sw-muted);
  padding: 4px 6px 2px;
  user-select: none;
}

.badge.is-live-pill { padding: 1px 8px; }

.tabs-wrap {
  border-bottom: 1px solid var(--sw-border);
  flex-shrink: 0;
}

.tabs {
  display: flex;
  gap: 20px;
  width: 100%;
  max-width: calc(var(--sw-col) + 32px);
  margin: 0 auto;
  padding: 6px 16px 0;
}

.tab {
  position: relative;
  padding: 4px 0 9px;
  border: none;
  background: transparent;
  color: var(--sw-muted);
  font-weight: 500;
  font-size: 13.5px;
  border-bottom: 2px solid transparent;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.tab:hover { color: var(--sw-fg); }
.tab.is-active { color: var(--sw-fg); font-weight: 650; border-bottom-color: var(--sw-fg); }

.tab-count {
  font-size: 13px;
  font-weight: 400;
  color: var(--sw-muted);
}

.main {
  flex: 1;
  overflow-y: auto;
  padding: 16px 16px 28px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.main > * {
  width: 100%;
  max-width: var(--sw-col);
  margin-left: auto;
  margin-right: auto;
}

/* Status: plain "● Live" text at the right of the header. */
.live-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--sw-muted);
  white-space: nowrap;
}
.live-text .dot { width: 6px; height: 6px; }
.live-text.is-live .dot { background: var(--sw-done); }
.live-text.is-warn .dot { background: var(--sw-warn-fg); }
.live-text.is-idle .dot { background: var(--sw-faint); }

/* Overflow menu holding rename / refresh / runs / live. */
.more-btn {
  border: none;
  background: transparent;
  color: var(--sw-muted);
  padding: 2px 4px;
  border-radius: 6px;
  font-size: 15px;
  line-height: 1;
}
.more-btn:hover, .more-btn.is-active { color: var(--sw-fg); background: var(--sw-card-hover); }
.more-menu {
  position: absolute;
  right: 16px;
  top: 40px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 170px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.more-menu .icon-btn {
  justify-content: flex-start;
  gap: 8px;
  border: none;
  background: transparent;
  padding: 6px 8px;
  font-size: 12.5px;
  color: var(--sw-fg);
}
.more-menu .icon-btn:hover { background: var(--sw-card-hover); }
.more-menu .run-row { flex-direction: column; align-items: stretch; gap: 0; }

.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  white-space: nowrap;
}

.badge.is-coord { background: var(--sw-coord-bg); color: var(--sw-coord-fg); border-color: var(--sw-coord-bd); }
.badge.is-claude { background: var(--sw-claude-bg); color: var(--sw-claude-fg); border-color: var(--sw-claude-bd); }
.badge.is-gemini { background: var(--sw-gemini-bg); color: var(--sw-gemini-fg); border-color: var(--sw-gemini-bd); }
.badge.is-ok { background: var(--sw-ok-bg); color: var(--sw-ok-fg); border-color: var(--sw-ok-bd); }
.badge.is-warn { background: var(--sw-warn-bg); color: var(--sw-warn-fg); border-color: var(--sw-warn-bd); }
.badge.is-err { background: var(--sw-err-bg); color: var(--sw-err-fg); border-color: var(--sw-err-bd); }
.badge.is-info { background: var(--sw-info-bg); color: var(--sw-info-fg); border-color: var(--sw-info-bd); }

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  display: inline-block;
}

.controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 2px;
}

.controls-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.search {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  font-size: 11.5px;
  outline: none;
}

.search:focus { border-color: var(--sw-info-bd); }

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.chip {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  color: var(--sw-muted);
  font-size: 11px;
}

.chip:hover { color: var(--sw-fg); }
.chip.is-active { background: var(--sw-info-bg); color: var(--sw-info-fg); border-color: var(--sw-info-bd); }

.card {
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  border-radius: 8px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.msg-card {
  border-left: 3px solid var(--sw-border);
}
.msg-card.from-coord { border-left-color: var(--sw-coord-fg); }
.msg-card.from-claude { border-left-color: var(--sw-claude-fg); }
.msg-card.from-gemini { border-left-color: var(--sw-gemini-fg); }

.msg-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: 11px;
}

.msg-seq {
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  color: var(--sw-muted);
  font-size: 10.5px;
}

.msg-arrow {
  color: var(--sw-muted);
  font-size: 11px;
}

.msg-time {
  margin-left: auto;
  color: var(--sw-muted);
  font-size: 10.5px;
}

.msg-subject {
  font-weight: 600;
  font-size: 12px;
  color: var(--sw-fg);
}

.msg-body {
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--sw-fg);
  opacity: 0.94;
}

.msg-body code {
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.16);
}

.link-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 0;
  color: var(--sw-info-fg);
  font-size: 11px;
}
.link-btn:hover { text-decoration: underline; }

.metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.metric {
  border: 1px solid var(--sw-border);
  background: var(--sw-card);
  border-radius: 8px;
  padding: 8px 10px;
}

.metric-val { font-size: 18px; font-weight: 700; line-height: 1.15; }
.metric-lbl { font-size: 10.5px; color: var(--sw-muted); margin-top: 2px; }

.section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sw-muted);
  margin-top: 4px;
}

.worker-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.worker-title {
  font-weight: 600;
  font-size: 12.5px;
  flex: 1;
  min-width: 120px;
}

.worker-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
  color: var(--sw-muted);
}

.worker-detail {
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--sw-border);
  font-size: 11.5px;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--sw-muted);
}

.empty {
  text-align: center;
  padding: 36px 16px;
  color: var(--sw-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.is-hidden { display: none !important; }

/* Export GIF dialog */
.gif-overlay { position: fixed; inset: 0; z-index: 50; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 20px; }
.gif-card { width: min(100%, 780px); max-height: 100%; display: flex; flex-direction: column; border-radius: 12px; border: 1px solid var(--sw-border);
  background: #111113; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6); overflow: hidden; }
.gif-head { display: flex; align-items: flex-start; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--sw-border); }
.gif-name { font-weight: 700; font-size: 14px; color: var(--sw-fg); word-break: break-all; }
.gif-meta { font-size: 12.5px; color: var(--sw-muted); margin-top: 2px; }
.gif-close { margin-left: auto; border: none; background: transparent; color: var(--sw-muted); font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 6px; }
.gif-close:hover { color: var(--sw-fg); background: var(--sw-card-hover); }
.gif-body { padding: 14px 16px; overflow: auto; display: flex; justify-content: center; min-height: 140px; align-items: center; }
.gif-body img { display: block; max-width: 100%; height: auto; border-radius: 10px; }
.gif-progress { width: 100%; max-width: 360px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--sw-muted); }
.gif-bar { height: 3px; border-radius: 3px; background: #2a2a2f; overflow: hidden; }
.gif-bar > div { height: 100%; background: #d4d4d8; width: 0%; }
.gif-foot { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-top: 1px solid var(--sw-border); font-size: 12.5px; color: var(--sw-muted); }
.gif-actions { display: flex; gap: 6px; }
.gif-act { border: 1px solid var(--sw-border); background: transparent; color: var(--sw-fg); font-size: 12.5px; padding: 4px 10px; border-radius: 7px; }
.gif-act:hover { background: var(--sw-card-hover); }
.gif-card { position: relative; }
.gif-menu { position: absolute; z-index: 2; min-width: 170px; padding: 4px; border-radius: 8px; border: 1px solid var(--sw-border);
  background: #1a1a1d; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5); display: flex; flex-direction: column; }
.gif-menu button { text-align: left; border: none; background: transparent; color: var(--sw-fg); font-size: 13px; padding: 6px 10px; border-radius: 6px; }
.gif-menu button:hover { background: var(--sw-card-hover); }
.gif-foot .gif-spacer { flex: 1; }
`

function initPanel(): void {
  const styleEl = document.createElement('style')
  styleEl.textContent = STYLES + AVATAR_STYLES + VIEW_STYLES + GRAPH_STYLES
  document.head.appendChild(styleEl)

  const state: UiState = {
    snapshot: null,
    model: null,
    loading: true,
    refreshing: false,
    error: null,
    activeTab: 'overview',
    boardFilterKey: 'all',
    boardQuery: '',
    boardTagFilter: 'all',
    boardMenuOpen: false,
    rulingsOpen: false,
    runsMenuOpen: false,
    runsSearch: '',
    graphExpandAll: false,
    graphPacing: 'even',
    graphSpeed: 1,
    membersQuery: '',
    autoScroll: true,
    expandedMsgs: new Set(),
    expandedMembers: new Set(),
    tasksOpen: false,
    threadTasksOpen: false,
    retiredOpen: false,
    graphView: 'hive',
    graphUpto: null,
    graphHideInactive: true,
    graphShowAll: false,
    playTimer: null,
    editingTitle: false,
    lastRunId: null,
    lastMsgCount: 0
  }

  document.body.innerHTML = `
    <div class="shell">
      <header class="header">
        <div class="header-top">
          <div id="titleEl" class="title" title="Double-click to rename run">Orca Swarm</div>
          <input id="titleInput" class="title-input is-hidden" type="text" placeholder="Run name (leave empty to reset)" />
          <span class="header-spacer"></span>
          <span id="statusPill" class="live-text is-idle"><span class="dot"></span>Idle</span>
          <button id="moreBtn" class="more-btn" title="More">⋯</button>
        </div>
        <div id="moreMenu" class="more-menu is-hidden">
          <button id="renameBtn" class="icon-btn is-hidden" title="Rename run">${SVG_EDIT} Rename run</button>
          <button id="refreshBtn" class="icon-btn" title="Refresh now">${SVG_REFRESH} Refresh</button>
          <span id="runRow" class="run-row is-hidden">
            <button id="runsBtn" class="icon-btn" title="Switch run">⇄ Switch run…</button>
            <button id="autoBtn" class="icon-btn is-hidden" title="Return to active workspace run">● Back to live run</button>
          </span>
        </div>
        <input id="runsSearchInput" class="runs-search is-hidden" type="text" placeholder="Search runs or projects…" />
        <div id="runsList" class="runs-list is-hidden"></div>
      </header>
      <div class="tabs-wrap"><nav class="tabs">
        <button class="tab is-active" data-tab="overview">Overview</button>
        <button class="tab" data-tab="board">Board <span id="cntBoard" class="tab-count">0</span></button>
        <button class="tab" data-tab="members">Members <span id="cntMembers" class="tab-count">0</span></button>
        <button class="tab" data-tab="graph">Graph</button>
      </nav></div>
      <main id="main" class="main"></main>
    </div>
  `

  const statusPill = document.getElementById('statusPill') as HTMLElement
  const titleEl = document.getElementById('titleEl') as HTMLElement
  const titleInput = document.getElementById('titleInput') as HTMLInputElement
  const renameBtn = document.getElementById('renameBtn') as HTMLButtonElement
  const refreshBtn = document.getElementById('refreshBtn') as HTMLButtonElement
  const runRow = document.getElementById('runRow') as HTMLElement
  const runsBtn = document.getElementById('runsBtn') as HTMLButtonElement
  const runsList = document.getElementById('runsList') as HTMLElement
  const runsSearchInput = document.getElementById('runsSearchInput') as HTMLInputElement
  const autoBtn = document.getElementById('autoBtn') as HTMLButtonElement
  const moreBtn = document.getElementById('moreBtn') as HTMLButtonElement
  const moreMenu = document.getElementById('moreMenu') as HTMLElement
  const setMoreOpen = (open: boolean): void => {
    moreMenu.classList.toggle('is-hidden', !open)
    moreBtn.classList.toggle('is-active', open)
  }
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    setMoreOpen(moreMenu.classList.contains('is-hidden'))
  })
  for (const b of [renameBtn, refreshBtn, runsBtn, autoBtn]) b.addEventListener('click', () => setMoreOpen(false))
  document.addEventListener('click', (e) => {
    if (!moreMenu.contains(e.target as Node) && e.target !== moreBtn) setMoreOpen(false)
  })
  const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs .tab'))
  const cntBoard = document.getElementById('cntBoard') as HTMLElement
  const cntMembers = document.getElementById('cntMembers') as HTMLElement
  const main = document.getElementById('main') as HTMLElement

  function applyTheme(scheme: string): void {
    const isLight = scheme === 'light'
    document.documentElement.classList.toggle('light', isLight)
    document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark')
  }

  const deps: ViewDeps = {
    avatar: renderAvatar,
    color: memberColor,
    mentioned: (m) => (state.model ? mentionedHandles(state.model, m) : [])
  }

  function playDelay(model: SwarmModel, idx: number): number {
    if (state.graphPacing === 'even') return 600 / state.graphSpeed
    const a = Date.parse(model.posts[idx]?.createdAt.replace(' ', 'T') + (model.posts[idx]?.createdAt.includes('T') ? '' : 'Z'))
    const nb = model.posts[idx + 1]
    const b = nb ? Date.parse(nb.createdAt.replace(' ', 'T') + (nb.createdAt.includes('T') ? '' : 'Z')) : NaN
    const gap = Number.isFinite(a) && Number.isFinite(b) ? b - a : 600
    return Math.max(150, Math.min(2000, gap)) / state.graphSpeed
  }

  function stopPlay(): void {
    if (state.playTimer) clearTimeout(state.playTimer)
    state.playTimer = null
  }

  function graphUpto(model: SwarmModel): number {
    const last = model.posts.length - 1
    return state.graphUpto == null ? last : Math.max(0, Math.min(last, state.graphUpto))
  }

  function setGraphUpto(model: SwarmModel, idx: number | null): void {
    const last = model.posts.length - 1
    state.graphUpto = idx == null || idx >= last ? null : Math.max(0, idx)
  }

  function togglePlay(): void {
    const model = state.model
    if (!model || model.posts.length === 0) return
    if (state.playTimer) {
      stopPlay()
      render()
      return
    }
    if (state.graphUpto == null) state.graphUpto = 0
    const tick = (): void => {
      const m = state.model
      if (!m) return stopPlay()
      const cur = graphUpto(m)
      setGraphUpto(m, cur + 1)
      if (state.graphUpto == null) {
        stopPlay()
        render()
        return
      }
      render()
      state.playTimer = setTimeout(tick, playDelay(m, graphUpto(m)))
    }
    state.playTimer = setTimeout(tick, playDelay(model, graphUpto(model)))
    render()
  }

  function toggleIn(set: Set<string>, id: string): void {
    if (set.has(id)) set.delete(id)
    else set.add(id)
  }

  function svgToImage(svg: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('could not render a frame'))
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    })
  }

  function bytesToBase64(bytes: Uint8Array): string {
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }

  let gifBusy = false
  async function exportGif(model: SwarmModel): Promise<void> {
    if (gifBusy || model.posts.length === 0) return
    gifBusy = true
    const title = (titleEl.textContent || 'swarm').trim()
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'swarm'
    const fileName = `${slug}-graph.gif`
    const overlay = document.createElement('div')
    overlay.className = 'gif-overlay'
    overlay.innerHTML = `
      <div class="gif-card" role="dialog" aria-label="Export GIF">
        <div class="gif-head">
          <div><div class="gif-name">${escapeHtml(fileName)}</div><div class="gif-meta" data-gif-meta>Rendering…</div></div>
          <button class="gif-close" type="button" title="Close">×</button>
        </div>
        <div class="gif-body" data-gif-body>
          <div class="gif-progress"><span data-gif-step>Preparing frames…</span><div class="gif-bar"><div data-gif-bar></div></div></div>
        </div>
        <div class="gif-foot"><span data-gif-status>Right-click the image to copy or save it.</span><span class="gif-spacer"></span><span class="gif-actions" data-gif-links></span></div>
      </div>`
    document.body.appendChild(overlay)
    let cancelled = false
    let url: string | null = null
    const close = (): void => {
      cancelled = true
      overlay.remove()
      if (url) URL.revokeObjectURL(url)
      gifBusy = false
      document.removeEventListener('keydown', onKey)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close()
    })
    ;(overlay.querySelector('.gif-close') as HTMLElement).addEventListener('click', close)
    const step = overlay.querySelector('[data-gif-step]') as HTMLElement
    const bar = overlay.querySelector('[data-gif-bar]') as HTMLElement
    const meta = overlay.querySelector('[data-gif-meta]') as HTMLElement

    try {
      const last = model.posts.length - 1
      const base = {
        model,
        edges: buildMentionEdges(model, last),
        hive: [],
        avatar: renderAvatar,
        avatarUri: avatarDataUri,
        mentioned: deps.mentioned,
        plan: state.snapshot?.plan ?? null
      }
      const layout = mentionsFrameLayout(base, state.graphHideInactive, state.graphExpandAll, state.graphShowAll)
      const MAX_FRAMES = 240
      const count = Math.min(MAX_FRAMES, model.posts.length)
      const indices = Array.from({ length: count }, (_, i) => (count === 1 ? last : Math.round((i * last) / (count - 1))))
      const canvas = document.createElement('canvas')
      canvas.width = GIF_W
      canvas.height = GIF_H
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('canvas unavailable')
      const frameRgba = async (idx: number): Promise<Uint8ClampedArray> => {
        const svg = renderMentionsFrame({ ...base, edges: buildMentionEdges(model, idx) }, layout, idx, title, state.graphExpandAll)
        const img = await svgToImage(svg)
        ctx.clearRect(0, 0, GIF_W, GIF_H)
        ctx.drawImage(img, 0, 0)
        return ctx.getImageData(0, 0, GIF_W, GIF_H).data
      }
      // Palette from a handful of frames spread over the run (always including the last).
      const sampleAt = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => indices[Math.round(f * (indices.length - 1))]))]
      const samples: Uint8ClampedArray[] = []
      for (const idx of sampleAt) samples.push(new Uint8ClampedArray(await frameRgba(idx)))
      if (cancelled) return
      const enc = new GifEncoder(GIF_W, GIF_H, buildPalette(samples))
      for (let i = 0; i < indices.length; i++) {
        if (cancelled) return
        const idx = indices[i]
        // Same pacing as live playback; a sampled step spans several posts.
        const span = i < indices.length - 1 ? indices[i + 1] - idx : 1
        let delay = 0
        for (let k = 0; k < span; k++) delay += playDelay(model, idx + k)
        delay = Math.min(delay, 3000)
        if (i === indices.length - 1) delay = 2500
        enc.addFrame(await frameRgba(idx), delay)
        step.textContent = `Rendering frame ${i + 1} of ${indices.length}…`
        bar.style.width = `${Math.round(((i + 1) / indices.length) * 100)}%`
        if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0))
      }
      const bytes = enc.finish()
      if (cancelled) return
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }))
      meta.textContent = `${enc.frames} frames · ${(bytes.length / (1024 * 1024)).toFixed(1)} MB`
      const body = overlay.querySelector('[data-gif-body]') as HTMLElement
      body.innerHTML = `<img src="${url}" alt="${escapeHtml(fileName)}" />`
      ;(overlay.querySelector('[data-gif-links]') as HTMLElement).innerHTML =
        `<button type="button" class="gif-act" data-gif-do="copy">Copy</button>` +
        `<button type="button" class="gif-act" data-gif-do="save">Save…</button>` +
        `<button type="button" class="gif-act" data-gif-do="open">Open</button>`
      const status = overlay.querySelector('[data-gif-status]') as HTMLElement
      const card = overlay.querySelector('.gif-card') as HTMLElement
      let menu: HTMLElement | null = null
      let sentId: string | null = null
      const closeMenu = (): void => {
        menu?.remove()
        menu = null
      }
      const doAction = async (what: string): Promise<void> => {
        closeMenu()
        try {
          if (what === 'save') {
            const files = (orca as unknown as { files?: { saveAs(o: { suggestedName?: string; mimeType?: string; data: ArrayBuffer }): Promise<{ status: string }> } }).files
            if (!files) throw new Error('saving is not available in this Orca window')
            const res = await files.saveAs({ suggestedName: fileName, mimeType: 'image/gif', data: bytes.slice().buffer })
            status.textContent = res.status === 'saved' ? 'Saved.' : 'Save cancelled.'
            return
          }
          status.textContent = what === 'copy' ? 'Copying…' : 'Opening…'
          if (!sentId) {
            const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
            const b64 = bytesToBase64(bytes)
            const CHUNK = 128 * 1024
            for (let i = 0, n = 0; i < b64.length; i += CHUNK, n++) {
              const ok = (await orca.plugin.request('orch.gifChunk', { id, index: n, data: b64.slice(i, i + CHUNK) })) as { ok?: boolean } | null
              if (!ok?.ok) throw new Error('could not hand the GIF to the plugin worker')
            }
            sentId = id
          }
          const res = (await orca.plugin.request('orch.gifFile', { action: what, name: fileName, id: sentId })) as {
            ok?: boolean
            error?: string
          } | null
          if (!res?.ok) throw new Error(res?.error || 'failed')
          status.textContent = what === 'copy' ? 'Copied: paste it into a chat or folder.' : 'Opened in your GIF viewer.'
        } catch (err) {
          status.textContent = `${what === 'copy' ? 'Copy' : what === 'save' ? 'Save' : 'Open'} failed: ${err instanceof Error ? err.message : String(err)}`
        }
      }
      overlay.querySelectorAll<HTMLElement>('[data-gif-do]').forEach((el) =>
        el.addEventListener('click', () => void doAction(el.dataset.gifDo || ''))
      )
      // The frame has no native image menu, so draw our own.
      body.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        closeMenu()
        const r = card.getBoundingClientRect()
        menu = document.createElement('div')
        menu.className = 'gif-menu'
        menu.style.left = `${e.clientX - r.left}px`
        menu.style.top = `${e.clientY - r.top}px`
        menu.innerHTML =
          `<button type="button" data-gif-menu="copy">Copy GIF</button>` +
          `<button type="button" data-gif-menu="save">Save GIF as…</button>` +
          `<button type="button" data-gif-menu="open">Open in viewer</button>`
        menu.querySelectorAll<HTMLElement>('[data-gif-menu]').forEach((el) =>
          el.addEventListener('click', (ev) => {
            ev.stopPropagation()
            void doAction(el.dataset.gifMenu || '')
          })
        )
        card.appendChild(menu)
      })
      card.addEventListener('click', (e) => {
        if (menu && !menu.contains(e.target as Node)) closeMenu()
      })
    } catch (err) {
      step.textContent = `Export failed: ${err instanceof Error ? err.message : String(err)}`
      meta.textContent = 'Failed'
    }
  }

  function bindViewEvents(): void {
    main.querySelectorAll<HTMLElement>('[data-vw-act]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        const act = el.dataset.vwAct
        if (act === 'toggle-tasks') state.tasksOpen = !state.tasksOpen
        else if (act === 'toggle-thread-tasks') state.threadTasksOpen = !state.threadTasksOpen
        else if (act === 'toggle-retired') state.retiredOpen = !state.retiredOpen
        else if (act === 'toggle-rulings') state.rulingsOpen = !state.rulingsOpen
        else if (act === 'toggle-board-menu') state.boardMenuOpen = !state.boardMenuOpen
        else if (act === 'clear-filter') state.boardFilterKey = 'all'
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-vw-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        state.activeTab = (el.dataset.vwTab as PanelTab) || 'board'
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-vw-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        state.boardFilterKey = el.dataset.vwFilter || 'all'
        state.activeTab = 'board'
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-vw-tag]').forEach((el) => {
      el.addEventListener('click', () => {
        state.boardTagFilter = el.dataset.vwTag || 'all'
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-vw-msg]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('a, button, input')) return
        if (window.getSelection()?.toString()) return
        toggleIn(state.expandedMsgs, el.dataset.vwMsg || '')
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-vw-member]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('a, input, pre')) return
        toggleIn(state.expandedMembers, el.dataset.vwMember || '')
        render()
      })
    })
    const boardSearch = document.getElementById('vwBoardSearch') as HTMLInputElement | null
    boardSearch?.addEventListener('input', () => {
      state.boardQuery = boardSearch.value
      render()
    })
    const membersSearch = document.getElementById('vwMembersSearch') as HTMLInputElement | null
    membersSearch?.addEventListener('input', () => {
      state.membersQuery = membersSearch.value
      render()
    })

    const model = state.model
    if (!model) return
    main.querySelectorAll<HTMLElement>('[data-graph-act]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = el.dataset.graphAct
        const cur = graphUpto(model)
        if (act === 'play') return togglePlay()
        if (act === 'show-all' || act === 'show-fewer') {
          state.graphShowAll = act === 'show-all'
          render()
          return
        }
        stopPlay()
        if (act === 'export-gif') {
          void exportGif(model)
          return
        }
        if (act === 'first') setGraphUpto(model, 0)
        else if (act === 'prev') setGraphUpto(model, cur - 1)
        else if (act === 'next') setGraphUpto(model, cur + 1)
        render()
      })
    })
    main.querySelectorAll<HTMLElement>('[data-graph-view]').forEach((el) => {
      el.addEventListener('click', () => {
        state.graphView = el.dataset.graphView === 'mentions' ? 'mentions' : 'hive'
        render()
      })
    })
    const scrub = document.getElementById('graphScrub') as HTMLInputElement | null
    scrub?.addEventListener('input', () => {
      stopPlay()
      setGraphUpto(model, Number(scrub.value))
      render()
    })
    main.querySelectorAll<HTMLSelectElement>('[data-graph-pacing]').forEach((el) => {
      el.addEventListener('change', () => {
        state.graphPacing = el.value === 'real' ? 'real' : 'even'
        render()
      })
    })
    main.querySelectorAll<HTMLSelectElement>('[data-graph-speed]').forEach((el) => {
      el.addEventListener('change', () => {
        const v = Number(el.value)
        state.graphSpeed = v === 4 ? 4 : v === 2 ? 2 : 1
        render()
      })
    })
    const expandAll = document.getElementById('graphExpandAll') as HTMLInputElement | null
    expandAll?.addEventListener('change', () => {
      state.graphExpandAll = expandAll.checked
      render()
    })
    const hide = document.getElementById('graphHideInactive') as HTMLInputElement | null
    hide?.addEventListener('change', () => {
      state.graphHideInactive = hide.checked
      render()
    })
  }

  function renderTab(snap: OrchSnapshot, run: RunDetail, model: SwarmModel): void {
    if (state.activeTab === 'overview') {
      main.innerHTML = renderOverview(model, run, snap.plan ?? null, { tasksOpen: state.tasksOpen, threadTasksOpen: state.threadTasksOpen, rulingsOpen: state.rulingsOpen, filterKey: state.boardFilterKey }, deps)
    } else if (state.activeTab === 'board') {
      if (state.boardFilterKey !== 'all' && !model.byKey.has(state.boardFilterKey)) state.boardFilterKey = 'all'
      main.innerHTML = renderBoard(model, {
          query: state.boardQuery,
          filterKey: state.boardFilterKey,
          tagFilter: state.boardTagFilter,
          menuOpen: state.boardMenuOpen,
          expanded: state.expandedMsgs
        }, deps)
    } else if (state.activeTab === 'members') {
      main.innerHTML = renderMembers(
        model,
        { query: state.membersQuery, retiredOpen: state.retiredOpen, expanded: state.expandedMembers },
        deps
      )
    } else {
      const upto = graphUpto(model)
      main.innerHTML = renderGraph(
        {
          model,
          edges: buildMentionEdges(model, upto),
          hive: buildHiveGroups(model, upto),
          avatar: renderAvatar,
          avatarUri: avatarDataUri,
          mentioned: deps.mentioned,
          plan: snap.plan ?? null
        },
        {
          view: state.graphView,
          upto,
          playing: state.playTimer != null,
          hideInactive: state.graphHideInactive,
          expandAll: state.graphExpandAll,
          showAll: state.graphShowAll,
          pacing: state.graphPacing,
          speed: state.graphSpeed
        }
      )
    }
    bindViewEvents()
  }

  function render(): void {
    const snap = state.snapshot
    const run = snap?.activeRun ?? null

    for (const btn of tabButtons) btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab)

    cntBoard.textContent = String(run?.messages.length ?? 0)
    cntMembers.textContent = String(run ? run.workers.filter((w) => w.phase !== 'succeeded' && w.phase !== 'failed').length + 1 : 0)

    if (run) {
      const activeCount = run.workers.filter(
        (w) => w.phase === 'working' || w.phase === 'waiting' || w.phase === 'blocked'
      ).length
      const openQ = run.questions.filter((q) => q.status === 'open').length
      const displayTitle = run.customName || snap?.plan?.title || run.objective
      titleEl.textContent = displayTitle
      titleEl.classList.toggle('is-hidden', state.editingTitle)
      titleInput.classList.toggle('is-hidden', !state.editingTitle)
      renameBtn.classList.toggle('is-hidden', state.editingTitle)
      if (openQ > 0) {
        statusPill.className = 'live-text is-warn'
        statusPill.innerHTML = `<span class="dot"></span>Waiting`
        statusPill.title = `${openQ} open question(s)`
      } else if (activeCount > 0) {
        statusPill.className = 'live-text is-live'
        statusPill.innerHTML = `<span class="dot"></span>Live`
        statusPill.title = `${activeCount} active`
      } else {
        statusPill.className = 'live-text is-idle'
        statusPill.innerHTML = `<span class="dot"></span>Settled`
      }
    } else {
      state.editingTitle = false
      titleEl.textContent = 'Orca Swarm'
      titleEl.classList.remove('is-hidden')
      titleInput.classList.add('is-hidden')
      renameBtn.classList.add('is-hidden')
      statusPill.className = 'live-text is-idle'
      statusPill.innerHTML = `<span class="dot"></span>Idle`
    }

    if (snap && snap.recentRuns.length > 0) {
      runRow.classList.remove('is-hidden')
      runsList.classList.toggle('is-hidden', !state.runsMenuOpen)
      runsSearchInput.classList.toggle('is-hidden', !state.runsMenuOpen)
      runsBtn.classList.toggle('is-active', state.runsMenuOpen)
      if (state.runsMenuOpen) {
        // Filter by search term
        const q = state.runsSearch.toLowerCase()
        const filtered = snap.recentRuns.filter((r) => {
          if (!q) return true
          const title = (r.customName || r.objective).toLowerCase()
          const proj = (r.projectName || '').toLowerCase()
          return title.includes(q) || proj.includes(q)
        })

        // Group: this project (matchScore > 0) vs other projects
        const thisProject = filtered.filter((r) => r.matchScore > 0)
        const otherByProject = new Map<string, RunSummary[]>()
        for (const r of filtered) {
          if (r.matchScore <= 0) {
            const key = r.projectName || '(No project)'
            const arr = otherByProject.get(key) || []
            arr.push(r)
            otherByProject.set(key, arr)
          }
        }

        // Sort within groups: newest first
        thisProject.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
        otherByProject.forEach((arr) => arr.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)))

        let html = ''

        if (thisProject.length > 0) {
          html += `<div class="section-label">This project</div>`
          for (const r of thisProject) {
            html += `<button class="run-item${r.runId === snap.selectedRunId ? ' is-selected' : ''}" data-run="${escapeHtml(r.runId)}"><span class="run-item-name">${escapeHtml(r.customName || r.objective)}</span><span class="run-item-meta">${r.activeWorkers} active · ${r.messageCount} msgs · ${escapeHtml(formatRelativeTime(r.updatedAt))}</span></button>`
          }
        }

        // Sort groups by newest run, put '(No project)' last
        const groupOrder = [...otherByProject.entries()].sort(
          (a, b) => {
            const aNewest = a[1][0].updatedAt
            const bNewest = b[1][0].updatedAt
            if (a[0] === '(No project)') return 1
            if (b[0] === '(No project)') return -1
            return bNewest > aNewest ? 1 : -1
          }
        )

        for (const [projName, runs] of groupOrder) {
          html += `<div class="section-label">${escapeHtml(projName)}</div>`
          for (const r of runs) {
            html += `<button class="run-item${r.runId === snap.selectedRunId ? ' is-selected' : ''}" data-run="${escapeHtml(r.runId)}"><span class="run-item-name">${escapeHtml(r.customName || r.objective)}</span><span class="run-item-meta">${r.activeWorkers} active · ${r.messageCount} msgs · ${escapeHtml(formatRelativeTime(r.updatedAt))}</span></button>`
          }
        }

        runsList.innerHTML = html || `<div class="empty">No matching runs</div>`

      }
      autoBtn.classList.toggle('is-hidden', snap.selectionMode !== 'manual')
    } else {
      runRow.classList.add('is-hidden')
      runsList.classList.add('is-hidden')
      runsSearchInput.classList.add('is-hidden')
    }

    if (state.loading && !snap) {
      main.innerHTML = '<div class="empty">Loading Orca orchestration runs…</div>'
      return
    }
    if (state.error || snap?.dbError) {
      main.innerHTML = `<div class="empty">Error reading orchestration state: ${escapeHtml(state.error || snap?.dbError || '')}</div>`
      return
    }
    if (!run) {
      main.innerHTML = `
        <div class="empty">
          <strong>No orchestration runs yet</strong>
          <span>Start a task with Claude in Orca and dispatched Claude &amp; Gemini workers and their messages will appear here live.</span>
        </div>
      `
      return
    }

    const prevTop = main.scrollTop
    const switchedRun = state.lastRunId !== run.runId
    const newMessages = run.messages.length > state.lastMsgCount
    state.lastRunId = run.runId
    state.lastMsgCount = run.messages.length

    const model = buildSwarmModel(run)
    state.model = model
    if (switchedRun) {
      stopPlay()
      state.graphUpto = null
      state.boardFilterKey = 'all'
      state.boardTagFilter = 'all'
    }

    const focused = document.activeElement as HTMLInputElement | null
    const focusId = focused && main.contains(focused) && focused.id ? focused.id : null
    const selStart = focusId ? focused!.selectionStart : null
    const selEnd = focusId ? focused!.selectionEnd : null

    renderTab(snap!, run, model)

    if (focusId) {
      const el = document.getElementById(focusId) as HTMLInputElement | null
      if (el) {
        el.focus()
        if (selStart != null && typeof el.setSelectionRange === 'function') {
          try {
            el.setSelectionRange(selStart, selEnd ?? selStart)
          } catch {
            // range inputs don't support selection
          }
        }
      }
    }

    if (state.activeTab === 'board' && state.autoScroll && (switchedRun || newMessages)) {
      main.scrollTop = main.scrollHeight
    } else {
      main.scrollTop = switchedRun ? 0 : prevTop
    }
  }

  async function requestState(): Promise<void> {
    try {
      const snap = await orca.plugin.request('orch.getState')
      state.snapshot = snap
      state.loading = false
      state.error = null
    } catch (err) {
      state.loading = false
      state.error = err instanceof Error ? err.message : String(err)
    }
    render()
  }

  function startRename(): void {
    const run = state.snapshot?.activeRun
    if (!run) return
    state.editingTitle = true
    titleInput.value = run.customName || run.objective
    render()
    titleInput.focus()
    titleInput.select()
  }

  function commitRename(): void {
    if (!state.editingTitle) return
    const run = state.snapshot?.activeRun
    state.editingTitle = false
    if (!run) {
      render()
      return
    }
    const next = titleInput.value.trim()
    const payloadName = next && next !== run.objective ? next : null
    void orca.plugin
      .request('orch.renameRun', { runId: run.runId, name: payloadName })
      .then((snap) => {
        state.snapshot = snap
        render()
      })
  }

  function cancelRename(): void {
    if (!state.editingTitle) return
    state.editingTitle = false
    render()
  }

  renameBtn.addEventListener('click', startRename)
  titleEl.addEventListener('dblclick', startRename)
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commitRename()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      cancelRename()
    }
  })
  titleInput.addEventListener('blur', commitRename)

  refreshBtn.addEventListener('click', () => {
    void orca.plugin.request('orch.refresh').then((snap) => {
      state.snapshot = snap
      state.error = null
      render()
    })
  })

  runsBtn.addEventListener('click', () => {
    state.runsMenuOpen = !state.runsMenuOpen
    render()
  })

  runsList.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('[data-run]')
    if (!item) return
    state.runsMenuOpen = false
    void orca.plugin.request('orch.selectRun', { runId: item.dataset.run || null }).then((snap) => {
      state.snapshot = snap
      state.boardFilterKey = 'all'
      state.boardTagFilter = 'all'
      render()
    })
  })

  runsSearchInput.addEventListener('input', () => {
    state.runsSearch = runsSearchInput.value
    render()
  })

  autoBtn.addEventListener('click', () => {
    void orca.plugin.request('orch.selectRun', { runId: null }).then((snap) => {
      state.snapshot = snap
      state.boardFilterKey = 'all'
      render()
    })
  })

  for (const btn of tabButtons) {
    btn.addEventListener('click', () => {
      state.activeTab = (btn.dataset.tab as PanelTab) || 'overview'
      render()
    })
  }

  orca.on('theme', ({ colorScheme }) => {
    applyTheme(colorScheme)
  })

  orca.plugin.on('orch.updated', (snap) => {
    state.snapshot = snap
    state.loading = false
    state.error = null
    render()
  })

  let pulling = false
  orca.plugin.on('orch.changed', () => {
    if (pulling) return
    pulling = true
    void requestState().finally(() => {
      pulling = false
    })
  })

  render()
  void requestState()
}

if (typeof document !== 'undefined' && typeof orca !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPanel, { once: true })
  } else {
    initPanel()
  }
}
