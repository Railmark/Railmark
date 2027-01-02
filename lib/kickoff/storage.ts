import { useSyncExternalStore } from 'react'
import { generation, scopeKey, ensureCurrent, subscribeScope } from '../cloud/scope'
import { desktopProfile } from '../cloud/desktop-profile'
import { useTeamStore } from '../cloud/team-store'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { label, type Draft } from './draft'
import { discardBusinessGraph } from './business'
import { mergeEditor } from './editor'

export function kickoffScope() {
  const s = useTeamStore.getState()
  const team = s.teams.find((t) => t.id === s.activeTeamId)
  return JSON.stringify([desktopProfile()?.profile, scopeKey(), s.user?.id, team?.membershipId])
}
export const useKickoffScope = () => useSyncExternalStore(subscribeScope, kickoffScope, () => '')
const key = (scope: string) => 'railmark.kickoff.v1:' + scope
export const agentKey = (scope: string) => key(scope) + ':agent'
const bufferKey = (scope: string, id: string) => key(scope) + ':typing:' + id

// Only this tab's unsent text belongs to the editor. Never reapply it to a later revision.
export function rememberTyping(scope: string, d: Draft) {
  const buffer = bufferKey(scope, d.id)
  const text = d.clarified ? d.input || '' : d.original
  const snapshot = {
    version: d.version,
    text,
    title: d.title,
    acceptance: d.acceptance,
    dismissedAssumption: !d.assumption,
    editorTitle: d.seed?.title,
    editorAcceptance: d.seed?.acceptance,
  }
  if ([text, d.title, d.acceptance].some((value) => detectMachineLeakReason(value))) sessionStorage.removeItem(buffer)
  else sessionStorage.setItem(buffer, JSON.stringify(snapshot))
}

export function restoreTyping(scope: string, id: string | undefined, fresh: Draft): Draft {
  if (!id) return fresh
  const saved = readDraft(scope, id)
  if (saved?.issueId) return fresh
  if (!saved && (id.startsWith('issue-') || fresh.issueId)) return fresh
  const current = saved ? mergeEditor(saved, fresh) : { ...fresh, id }
  if (current.confirmed || current.request) return current
  try {
    const input = JSON.parse(sessionStorage.getItem(bufferKey(scope, id)) || 'null')
    if (
      input?.version === current.version &&
      typeof input.text === 'string' &&
      typeof input.title === 'string' &&
      typeof input.acceptance === 'string'
    ) {
      if (!current.clarified) return { ...current, original: input.text }
      return {
        ...current,
        input: input.text,
        title: input.editorTitle === fresh.seed?.title ? input.title : current.title,
        acceptance: input.editorAcceptance === fresh.seed?.acceptance ? input.acceptance : current.acceptance,
        assumption: input.dismissedAssumption && input.editorAcceptance === fresh.seed?.acceptance ? '' : current.assumption,
      }
    }
  } catch {
    /* A missing tab buffer never invalidates a saved draft. */
  }
  return current
}
export function allDrafts(scope: string): Draft[] {
  const data = JSON.parse(localStorage.getItem(key(scope)) ?? '[]')
  if (!Array.isArray(data)) throw Error(label('草稿数据不可读', 'Cannot read saved drafts.'))
  return data
}
export function readDraft(scope: string, id: string) {
  return allDrafts(scope).find((d) => d.id === id)
}
export async function saveDraft(scope: string, d: Draft) {
  const token = generation()
  if (
    [
      d.original,
      d.input || '',
      d.title,
      d.acceptance,
      JSON.stringify(d.documentContext ?? {}),
      JSON.stringify(d.seed ?? {}),
      JSON.stringify(d.answers),
      JSON.stringify(d.arrangement ?? {}),
    ].some((value) => detectMachineLeakReason(value) === 'credential')
  )
    throw Error(label('请移除凭据再保存草稿', 'Remove credentials before saving.'))
  const write = () => {
    ensureCurrent(token)
    const all = allDrafts(scope)
    const prior = all.find((v) => v.id === d.id)
    if ((prior?.version ?? 0) !== d.version) throw Error(label('草稿已更新，请重新打开', 'Draft changed. Reopen it.'))
    const newPreview = d.phase === 'preview' &&
      (!d.previewRequest || prior?.previewRequest !== d.previewRequest || prior.proposalHash !== d.proposalHash)
    const next = { ...d, version: d.version + 1, previewRequest: newPreview ? crypto.randomUUID() : d.previewRequest }
    localStorage.setItem(key(scope), JSON.stringify([next, ...all.filter((v) => v.id !== d.id)]))
    try {
      sessionStorage.removeItem(bufferKey(scope, d.id))
    } catch {
      /* session storage may be unavailable */
    }
    return next
  }
  const locks = typeof navigator !== 'undefined' && navigator.locks
  return locks ? locks.request(key(scope), write) : write()
}
export async function discardDraft(scope: string, id: string): Promise<void> {
  const epoch = generation()
  const discard = () => {
    ensureCurrent(epoch)
    if (kickoffScope() !== scope) throw Error(label('工作区已切换', 'Workspace changed'))
    const rows = allDrafts(scope)
    const row = rows.find((d) => d.id === id)
    if (row && (row.issueId || row.intent || row.request || row.savedId || row.result)) return
    if (row) localStorage.setItem(key(scope), JSON.stringify(rows.filter((d) => d.id !== id)))
    discardBusinessGraph(scope, id)
    try {
      sessionStorage.removeItem(bufferKey(scope, id))
    } catch {
      /* No session to clear. */
    }
  }
  const locks = typeof navigator !== 'undefined' && navigator.locks
  return locks ? locks.request(key(scope), discard) : discard()
}
export async function bindDraftToIssue(
  scope: string,
  draftId: string,
  issueId: number,
  revision: number,
): Promise<Draft | undefined> {
  if (!draftId || !issueId) return undefined
  const epoch = generation()
  const targetId = 'issue-' + issueId
  const bind = () => {
    ensureCurrent(epoch)
    if (kickoffScope() !== scope) throw Error(label('工作区已切换', 'Workspace changed'))
    const rows = allDrafts(scope)
    const prior = rows.find((d) => d.id === draftId)
    if (!prior) return rows.find((d) => d.id === targetId)
    const bound: Draft = {
      ...prior,
      id: targetId,
      issueId,
      revision: revision || 1,
      savedId: undefined,
      version: prior.version + 1,
    }
    const nextRows = [bound, ...rows.filter((d) => d.id !== draftId && d.id !== targetId)]
    localStorage.setItem(key(scope), JSON.stringify(nextRows))
    try {
      sessionStorage.removeItem(bufferKey(scope, draftId))
      sessionStorage.removeItem(bufferKey(scope, targetId))
    } catch {
      /* session storage may be unavailable */
    }
    return bound
  }
  const locks = typeof navigator !== 'undefined' && navigator.locks
  return locks ? locks.request(key(scope), bind) : bind()
}
export function savedFor(scope: string, issueId: number) {
  return allDrafts(scope).find((d) =>
    issueId ? d.issueId === issueId || d.savedId === issueId : !d.issueId && (!d.savedId || !d.result),
  )
}
