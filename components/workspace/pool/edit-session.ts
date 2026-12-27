import { useLayoutEffect, useState } from 'react'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import type { LinkDraft } from '@/components/editors/link-draft'
import type { RequirementFieldsDraft, useRequirementDraft } from '@/components/editors/use-requirement-draft'
import type { RequirementEditTarget } from '../requirement/requirement-inline-form'

type Fields = { draft: RequirementFieldsDraft, links: LinkDraft[] }
type Snapshot = Fields & { initial: Fields, issueKey: string }
type Editor = ReturnType<typeof useRequirementDraft>

export function draftKey(item: Requirement, target: RequirementEditTarget, detail: boolean) {
  const team = useTeamStore.getState()
  const area = detail ? target : target === 'request-projects' ? 'links' : 'document'
  return 'railmark:backlog:edit:v1:' + JSON.stringify([scopeKey(team), team.user?.id, item.id, area])
}

function valid({ draft, links }: Fields, item: Requirement) {
  return draft.id === item.id && draft.parentId === item.parentId
    && [draft.title, draft.direction, draft.sourceUrl, draft.background, draft.implementation, draft.scope,
      draft.acceptance, draft.category, draft.state, draft.priority, draft.assignee].every(field => typeof field === 'string')
    && Array.isArray(draft.labels) && draft.labels.every(x => typeof x === 'string')
    && (draft.bodyDocument == null || typeof draft.bodyDocument === 'string')
    && Array.isArray(links) && links.every(link => typeof link?.draftId === 'string' && typeof link.pushTarget === 'string')
}

export function readEdit(key: string, item: Requirement) {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    const value: Snapshot = JSON.parse(raw)
    if (value.issueKey !== item.key || !valid(value, item) || !valid(value.initial, item)) return
    return value
  } catch { return }
}

function store(key: string, value?: Snapshot) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
    return true
  } catch {
    try { sessionStorage.removeItem(key) } catch { /* Storage disabled. */ }
    return false
  }
}

export function useEditSession(item: Requirement, editor: Editor, editing?: RequirementEditTarget, detail = false) {
  const [key, setKey] = useState('')
  const [restored, setRestored] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const { initial, draft, links, dirty } = editor
  useLayoutEffect(() => {
    if (!editing || !key) return
    const ok = store(key, dirty ? { initial, draft, links, issueKey: item.key } : undefined)
    setTemporary(dirty && !ok)
  }, [key, editing, dirty, initial, draft, links, item.key])

  function begin(target: RequirementEditTarget) {
    const name = draftKey(item, target, detail)
    const saved = readEdit(name, item)
    setKey(name)
    setRestored(!!saved)
    editor.reset(item, saved)
  }
  function clear() {
    if (key) store(key)
    setKey('')
    setRestored(false)
    setTemporary(false)
  }
  return { begin, clear, restored, temporary }
}
