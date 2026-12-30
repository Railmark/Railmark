import { useSyncExternalStore } from 'react'
import { generation, scopeKey, ensureCurrent, subscribeScope } from '../cloud/scope'
import { desktopProfile } from '../cloud/desktop-profile'
import { useTeamStore } from '../cloud/team-store'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { label, type Draft } from './draft'

export function kickoffScope() {
  const s = useTeamStore.getState()
  const team = s.teams.find((t) => t.id === s.activeTeamId)
  return JSON.stringify([desktopProfile()?.profile, scopeKey(), s.user?.id, team?.membershipId])
}
export const useKickoffScope = () => useSyncExternalStore(subscribeScope, kickoffScope, () => '')
const key = (scope: string) => 'railmark.kickoff.v1:' + scope
export const agentKey = (scope: string) => key(scope) + ':agent'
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
    [d.original, d.input || '', d.title, d.acceptance, JSON.stringify(d.seed ?? {})].some(
      (value) => detectMachineLeakReason(value) === 'credential',
    )
  )
    throw Error(label('请移除凭据再保存草稿', 'Remove credentials before saving.'))
  const write = () => {
    ensureCurrent(token)
    const all = allDrafts(scope)
    const prior = all.find((v) => v.id === d.id)
    if ((prior?.version ?? 0) !== d.version) throw Error(label('草稿已更新，请重新打开', 'Draft changed. Reopen it.'))
    const newPreview = d.phase === 'preview' && (!prior?.previewRequest || prior.proposalHash !== d.proposalHash)
    const next = { ...d, version: d.version + 1, previewRequest: newPreview ? crypto.randomUUID() : d.previewRequest }
    localStorage.setItem(key(scope), JSON.stringify([next, ...all.filter((v) => v.id !== d.id)]))
    return next
  }
  const locks = typeof navigator !== 'undefined' && navigator.locks
  return locks ? locks.request(key(scope), write) : write()
}
export function savedFor(scope: string, issueId: number) {
  return allDrafts(scope).find((d) =>
    issueId ? d.issueId === issueId || d.savedId === issueId : !d.issueId && (!d.savedId || !d.result),
  )
}
