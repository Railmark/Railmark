'use client'

import { useRef, useState } from 'react'
import { readableError } from '@/lib/utils'
import type { Requirement, SaveRequirementInput } from '@/lib/mygo'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { useWorkspace } from '@/lib/workspace-store'
import { useCollab } from '@/lib/collab/store'
import { ask, useAgent } from '@/lib/kickoff/agent'
import { confirmKickoff, receipt } from '@/lib/kickoff/confirm'
import { label as l, applyAnswer, draftFor, type Draft, type Arrangement } from '@/lib/kickoff/draft'
import { allDrafts, readDraft, savedFor, saveDraft, kickoffScope } from '@/lib/kickoff/storage'
import { lookup, roster, stale, targetKey } from '@/lib/kickoff/requirement'
import { preview, type Preview } from '@/lib/kickoff/controller'
export type Props = {
  issue?: Requirement
  seed?: Omit<SaveRequirementInput, 'projects'>
  links?: SaveRequirementInput['projects']
  onOpen?: (id: number, versionId: number) => void
}
function initial({ issue, seed, links }: Props) {
  const text = issue
    ? [issue.title, issue.background, issue.scope, issue.implementation].filter(Boolean).join('\n')
    : [seed?.title, seed?.background, seed?.scope, seed?.implementation].filter(Boolean).join('\n')
  const fresh = draftFor(text, issue)
  if (issue || !seed) return fresh
  return {
    ...fresh,
    seed: structuredClone(seed),
    versionId: seed.versionId,
    squadId: seed.squadId,
    direction: seed.direction,
    category: seed.category,
    owner: seed.assigneeActorId || undefined,
    previousOwner: seed.assignee,
    product: seed.productActorId,
    engineer: seed.engineerId,
    title: seed.title,
    acceptance: seed.acceptance,
    targets:
      links?.map((p) => ({
        projectId: p.projectId,
        directoryId: p.directoryId,
        group: p.group,
        branch: p.branch,
        state: p.state,
        baseBranch: p.baseBranch,
        pushTarget: p.pushTarget,
        name: p.projectName,
      })) || [],
  }
}

export function useWizard(props: Props & { scope: string; close: () => void }) {
  const { scope, issue, close } = props
  const ws = useWorkspace((s) => s.data)
  const agent = useAgent()
  const [d, set] = useState<Draft>(() => {
    const previous = savedFor(scope, issue?.id || 0)
    const fresh = initial(props)
    if (!previous || issue || previous.intent || !fresh.original.trim()) return previous ?? fresh
    return JSON.stringify(fresh.seed) === JSON.stringify(previous.seed) ? previous : fresh
  })
  const [plan, setPlan] = useState<Preview>()
  const [error, setError] = useState('')
  const [busy, mark] = useState(false)
  const pending = useRef(false)
  const live = useCollab((s) => s.sessions.find((row) => row.id === d.result?.session && row.requirementId === d.savedId))
  const result = d.result && live ? { ...d.result, ...receipt(live) } : d.result
  if (!ws) return null
  const workspace = ws
  let members: ReturnType<typeof roster>
  try {
    members = roster(d)
  } catch {
    return null
  }
  const { humans, team, state, squad } = members
  const canRetry = result?.status === 'failed' && !result.session
  const reconcile = () => void action(() => confirmKickoff(scope, d, d.digest!))
  const hasOwner = humans.some((h) => h.id === d.owner)
  const title = l('一句话开工', 'Quick kickoff')
  const drafts = !issue && !d.request ? allDrafts(scope).filter((row) => !row.issueId && !row.savedId && row.id !== d.id) : []
  function switchDraft(id?: string) {
    void action(async (check) => {
      if (d.request || issue) throw stale()
      if (d.original.trim()) await saveDraft(scope, d)
      check()
      const next = id ? readDraft(scope, id) : initial(props)
      if (!next || next.issueId || next.savedId) throw stale()
      setPlan(undefined)
      return next
    })
  }
  const reset = () => switchDraft()
  const patch = (changes: Partial<Draft>) => {
    setError('')
    set({ ...d, ...changes })
  }
  async function action(work: (check: () => void) => Promise<Draft | void>) {
    if (pending.current) return
    pending.current = true
    mark(true)
    setError('')
    const epoch = generation()
    function check() {
      ensureCurrent(epoch)
      if (scope !== kickoffScope()) throw stale()
    }
    try {
      const next = await work(check)
      check()
      if (next) set(next)
    } catch (e) {
      if (epoch === generation()) {
        const saved = readDraft(scope, d.id)
        if (saved && saved.version > d.version) set(saved)
        setError(readableError(e))
      }
    } finally {
      pending.current = false
      mark(false)
    }
  }
  function advance(work: () => Promise<Draft> | Draft) {
    void action(async (check) => {
      const next = await work()
      check()
      return saveDraft(scope, next)
    })
  }
  function dismiss() {
    if (pending.current) return
    if (!issue && d.savedId && result?.id === d.savedId && props.onOpen) {
      openIssue()
      return
    }
    if (!d.original.trim() || d.result || d.request) {
      close()
      return
    }
    void action(async (check) => {
      await saveDraft(scope, d)
      check()
      close()
    })
  }
  function clarify() {
    void action(async (check) => {
      const snapshot = await saveDraft(scope, d)
      check()
      set(snapshot)
      const reply = await ask(scope, snapshot, 'clarify', snapshot.input || '')
      check()
      const next = applyAnswer(snapshot, snapshot.input || '', reply)
      if (next.lookup)
        next.references = await Promise.all(
          next.targets.map(async (target) => {
            const term = next.lookup!
            try {
              const proof = await lookup(next, target, term)
              return { term, key: proof.key, commit: proof.commit }
            } catch {
              return { term, key: targetKey(target), commit: '' }
            }
          }),
        )
      check()
      return saveDraft(scope, next)
    })
  }
  function review(arrangement?: Arrangement, extra: Partial<Draft> = {}) {
    void action(async (check) => {
      const next: Draft = { ...d, phase: 'preview', manual: !arrangement, arrangement, ...extra }
      const compiled = await preview(next, workspace)
      check()
      const saved = await saveDraft(scope, { ...next, proposalHash: compiled.signature })
      setPlan(compiled)
      return saved
    })
  }
  function confirm() {
    if (!plan || plan.signature !== d.proposalHash) return
    void action(async () => confirmKickoff(scope, d, plan.signature))
  }
  function openIssue() {
    if (!result?.id) return
    close()
    if (props.onOpen) props.onOpen(result.id, result.versionId)
    else useWorkspace.getState().openRequirement(result.id, result.versionId)
  }

  return {
    d,
    set,
    plan,
    setPlan,
    scope,
    issue,
    close,
    workspace,
    busy,
    error,
    setError,
    agent,
    result,
    humans,
    team,
    state,
    squad,
    canRetry,
    reconcile,
    hasOwner,
    title,
    reset,
    drafts,
    switchDraft,
    patch,
    action,
    advance,
    dismiss,
    clarify,
    review,
    confirm,
    openIssue,
  }
}
export type WizardState = NonNullable<ReturnType<typeof useWizard>>
