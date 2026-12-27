import { useCallback, useState, useSyncExternalStore } from 'react'
import { validConsultReference, type ConsultDraft } from '@/lib/collab/guest-consult'
import type { CollabSession } from '@/lib/collab/types'

const unsaved = new Map<string, string>()

export function readDraft(key: string) {
  if (unsaved.has(key)) return unsaved.get(key)!
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}

const listeners = new Map<string, Set<() => void>>()

type Channel = 'flow' | 'discussion'

export function createConsultDrafts(scope: string, actor: number) {
  const drafts = new Map<string, ConsultDraft | undefined>()
  const key = (sessionId: string) => 'railmark.collab.consultDraft.' + JSON.stringify([scope, actor, sessionId])
  function get(id: string) {
    if (!drafts.has(id)) {
      let saved: ConsultDraft | undefined
      try {
        const value = JSON.parse(readDraft(key(id)) || 'null')
        if (typeof value?.question === 'string' && value.question.trim() &&
          (value.actorId == null || Number.isSafeInteger(value.actorId)) &&
          (value.stageId == null || typeof value.stageId === 'string') &&
          validConsultReference(value) &&
          (!value.origin || (['flow', 'discussion'].includes(value.origin.channel) && typeof value.origin.text === 'string')))
          saved = value
      } catch { /* Ignore a corrupt local draft. */ }
      drafts.set(id, saved)
    }
    return drafts.get(id)
  }
  function set(id: string, next?: ConsultDraft, expected?: ConsultDraft) {
    if (expected && get(id) !== expected) return false
    drafts.set(id, next)
    writeDraft(key(id), next?.question?.trim() ? JSON.stringify(next) : '')
    return true
  }
  return { get, set }
}

export function readComposerDrafts(key: string) {
  const flow = readDraft(key)
  const discussion = readDraft(key + '.discussion')
  const recent = readDraft(key + '.recent')
  const preferred: Channel = discussion.trim() && (!flow.trim() || recent !== 'flow') ? 'discussion' : 'flow'
  return { flow, discussion, preferred }
}

export function writeComposerDraft(key: string, channel: Channel, value: string) {
  writeDraft(channel === 'flow' ? key : key + '.discussion', value)
  writeDraft(key + '.recent', value.trim() ? channel : '')
}

function useDraftSubscription(key: string) {
  return useCallback((notify: () => void) => {
    const subscribers = listeners.get(key) ?? new Set<() => void>()
    listeners.set(key, subscribers)
    subscribers.add(notify)
    return () => {
      subscribers.delete(notify)
      if (!subscribers.size) listeners.delete(key)
    }
  }, [key])
}

export function useDraftPreview(key: string) {
  const subscribe = useDraftSubscription(key + '.recent')
  return useSyncExternalStore(subscribe, () => {
    const drafts = readComposerDrafts(key)
    return drafts[drafts.preferred].trim()
  }, () => '')
}

export function writeDraft(key: string, next: string) {
  try {
    if (next) localStorage.setItem(key, next)
    else localStorage.removeItem(key)
    unsaved.delete(key)
  } catch {
    if (!key.startsWith('railmark.collab.decision.')) return
    unsaved.set(key, next)
  }
  listeners.get(key)?.forEach(notify => notify())
}

export function decisionDraftKey(scope: string, actor: number, session: CollabSession) {
  const { id, stageIndex, stages, gate } = session
  return 'railmark.collab.decision.' + JSON.stringify([scope, actor, id, stageIndex, stages[stageIndex]?.id, gate?.id])
}

export function useDecisionDraft(key: string) {
  const subscribe = useDraftSubscription(key)
  const value = useSyncExternalStore(subscribe, () => readDraft(key), () => '')
  return { key, value, update: (next: string) => writeDraft(key, next) }
}

export async function submitDecision(send: () => Promise<void>, ...drafts: { key: string, value: string }[]) {
  try { await send() } catch { return false }
  if (drafts.every(({ key, value }) => readDraft(key) === value))
    for (const { key } of drafts) writeDraft(key, '')
  return true
}

export function useDraft(key: string) {
  const [value, setValue] = useState(() => readDraft(key))
  function update(next: string) {
    setValue(next)
    writeDraft(key, next)
  }
  return [value, update] as const
}
