import type { Entry, Run } from './run'

export type ContentOrigin = 'human' | 'bot' | 'execution' | 'verifier' | 'confirmed_bot' | 'edited_bot'

// A staged draft remains machine-derived even after partial edits. Comparing
// text distinguishes confirmation from editing; it never grants human origin.
export function draftOrigin(draft: Entry | undefined, text: string): ContentOrigin {
  return draft ? (draft.text.trim() === text.trim() ? 'confirmed_bot' : 'edited_bot') : 'human'
}

export function entryOrigin(entry: Entry, draft?: Entry): ContentOrigin {
  if (entry.kind === 'draft' || entry.kind === 'proposal') return 'bot'
  if (entry.kind === 'verify') return 'verifier'
  if (entry.kind === 'edit' || entry.kind === 'error') return 'execution'
  if (entry.kind === 'pass' || entry.kind === 'reject') return draftOrigin(draft, entry.text)
  return 'human'
}

export function pendingDraft(run?: Run) {
  const step = run?.plan.steps[run.cursor]
  if (!step || !run) return
  const last = run.log.findLast(e => e.step.id === step.id && !e.expert && ['pass','reject','proposal','draft'].includes(e.kind))
  return last?.kind === 'draft' ? last : undefined
}
