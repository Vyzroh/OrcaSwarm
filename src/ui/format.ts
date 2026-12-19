import type { OrchMessage, ProviderKind, WorkerPhase } from '../protocol'

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderFormattedText(raw: string): string {
  const escaped = escapeHtml(raw)
  return escaped.replace(/`([^`\n]+)`/g, '<code>$1</code>')
}

export function formatRelativeTime(isoOrSql: string): string {
  if (!isoOrSql) return ''
  const norm = isoOrSql.includes('T') ? isoOrSql : isoOrSql.replace(' ', 'T') + 'Z'
  const ts = Date.parse(norm)
  if (!Number.isFinite(ts)) return isoOrSql
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export function formatModelShort(model: string | null): string {
  if (!model) return ''
  return model
    .replace(/^claude-/, '')
    .replace(/^gemini-/, 'Gemini ')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

export function providerBadgeClass(p: ProviderKind): string {
  if (p === 'coordinator') return 'is-coord'
  if (p === 'claude') return 'is-claude'
  if (p === 'antigravity') return 'is-gemini'
  return ''
}

export function phaseBadge(phase: WorkerPhase): { cls: string; label: string } {
  switch (phase) {
    case 'working':
      return { cls: 'is-info', label: 'Working' }
    case 'waiting':
      return { cls: 'is-warn', label: 'Waiting' }
    case 'succeeded':
      return { cls: 'is-ok', label: 'Done' }
    case 'failed':
      return { cls: 'is-err', label: 'Failed' }
    case 'stopped':
      return { cls: '', label: 'Stopped' }
    case 'blocked':
      return { cls: 'is-err', label: 'Blocked' }
    default:
      return { cls: '', label: 'Idle' }
  }
}

export function messageTypeBadge(msg: OrchMessage): string {
  if (msg.type === 'question') {
    if (msg.questionStatus === 'answered') {
      return '<span class="badge is-ok">question · answered</span>'
    }
    if (msg.questionStatus === 'open') {
      return '<span class="badge is-warn">question · open</span>'
    }
    return '<span class="badge is-info">directive</span>'
  }
  if (msg.type === 'worker_done') return '<span class="badge is-ok">worker done</span>'
  if (msg.type === 'escalation') return '<span class="badge is-err">escalation</span>'
  if (msg.type === 'status') return '<span class="badge is-info">reply</span>'
  return `<span class="badge">${escapeHtml(msg.type)}</span>`
}

export function workerSortRank(phase: WorkerPhase): number {
  if (phase === 'waiting') return 0
  if (phase === 'working') return 1
  if (phase === 'blocked') return 2
  if (phase === 'failed' || phase === 'stopped') return 3
  if (phase === 'succeeded') return 4
  return 5
}

