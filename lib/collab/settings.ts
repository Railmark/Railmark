import { scopeKey } from '../cloud/scope'

function suggestionKey(workflowId: number, actorId: number) {
  return 'railmark.collab.suggestions.' + JSON.stringify([scopeKey(), actorId, workflowId])
}

export function allowsSuggestions(workflowId: number, actorId: number) {
  try { return localStorage.getItem(suggestionKey(workflowId, actorId)) === 'true' }
  catch { return false }
}

export function saveSuggestions(workflowId: number, actorId: number, enabled: boolean) {
  if (workflowId <= 0 || actorId <= 0) return false
  try {
    localStorage.setItem(suggestionKey(workflowId, actorId), String(enabled))
    if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('railmark:collab-suggestions'))
    return true
  } catch { return false }
}

export type NoticeMode = 'all' | 'mentions' | 'tasks'
export interface NoticeSettings {
  mode: NoticeMode
  failed: boolean
  completed: boolean
  intervention?: boolean
  steps?: boolean
}

export function noticeKey(actorId: number) {
  return 'railmark.collab.notices.' + JSON.stringify([scopeKey(), actorId])
}

export function readNoticeSettings(key: string): NoticeSettings {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}')
    return {
      mode: data.mode === 'all' || data.mode === 'tasks' ? data.mode : 'mentions',
      failed: data.failed !== false,
      completed: data.completed !== false,
      ...(data.intervention === false && { intervention: false }),
      ...(data.steps === true && { steps: true }),
    }
  } catch {
    return { mode: 'mentions', failed: true, completed: true }
  }
}

function inviteKey(workflowId: number) {
  return 'railmark.collab.invites.' + JSON.stringify([scopeKey(), workflowId])
}

export function allowsInvites(workflowId: number) {
  try { return localStorage.getItem(inviteKey(workflowId)) !== 'false' }
  catch { return true }
}

export function saveInvites(workflowId: number, enabled: boolean) {
  if (workflowId <= 0) return false
  try {
    localStorage.setItem(inviteKey(workflowId), String(enabled))
    return true
  } catch { return false }
}

function guestKey(workflowId: number) {
  return 'railmark.collab.guests.' + JSON.stringify([scopeKey(), workflowId])
}

export function allowsGuestBots(workflowId: number) {
  try { return localStorage.getItem(guestKey(workflowId)) !== 'false' }
  catch { return true }
}

export function saveGuestBots(workflowId: number, enabled: boolean) {
  if (workflowId <= 0) return false
  try {
    localStorage.setItem(guestKey(workflowId), String(enabled))
    return true
  } catch { return false }
}
