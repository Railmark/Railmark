import type { LinkDraft } from '@/components/editors/link-draft'
import type { RequirementFieldsDraft } from '@/components/editors/use-requirement-draft'
import { PRIORITIES, REQUIREMENT_STATES } from '@/lib/constants'
import type { Method } from './planning'

// The key includes the workspace and actor. Never fall back to a different session's drafts.
// An empty snapshot masks stale data when sessionStorage.removeItem itself is unavailable.
const volatileDrafts = new Map<string, string>()

export interface PoolDraft {
  draft: RequirementFieldsDraft
  links: LinkDraft[]
  customLine: boolean
  decision?: { range: string; method: Method }
  retryKey?: string
  assistantId?: string
  assistantChecks?: Record<string, string>
}

function isNewDraft(value: PoolDraft) {
  const { draft, links } = value
  // Restoration must never turn a new issue into an update, even with stale data.
  return draft?.id === 0 && draft.parentId === 0 && Number.isSafeInteger(draft.versionId)
    && (value.assistantId === undefined || typeof value.assistantId === 'string')
    && [draft.title, draft.direction, draft.category, draft.background, draft.implementation, draft.scope,
      draft.acceptance, draft.assignee, draft.sourceUrl].every(field => typeof field === 'string')
    && (!draft.plannedDate || /^\d{4}-\d{2}-\d{2}$/.test(draft.plannedDate))
    && PRIORITIES.some(row => row.id === draft.priority) && REQUIREMENT_STATES.some(row => row.id === draft.state)
    && Array.isArray(links) && links.every(link => typeof link?.draftId === 'string' && typeof link.pushTarget === 'string')
    && (!value.decision || ['keep', 'clamp', 'clear'].includes(value.decision.method ?? ''))
}

export function readPoolDrafts(key?: string): PoolDraft[] {
  try {
    const raw = key && (volatileDrafts.get(key) ?? sessionStorage.getItem(key))
    if (!raw) return []
    const value = JSON.parse(raw)
    // Single-draft sessions remain readable after upgrading.
    return (Array.isArray(value) ? value : [value]).filter(item => item && isNewDraft(item))
  } catch {
    return []
  }
}

export function hasPoolDraft(key: string) {
  return readPoolDrafts(key).length > 0
}

export function savePoolDrafts(key: string | undefined, drafts: PoolDraft[]): boolean {
  if (!key) return false
  const raw = drafts.length ? JSON.stringify(drafts) : ''
  try {
    if (raw) sessionStorage.setItem(key, raw)
    else sessionStorage.removeItem(key)
    volatileDrafts.delete(key)
    return true
  } catch {
    // A remount (e.g. starting a separate issue) must see the same draft until reload.
    volatileDrafts.set(key, raw)
    return false
  }
}
