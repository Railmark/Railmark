'use client'

import { useEffect, useRef, useState } from 'react'
import { readableError } from '@/lib/utils'
import { clearProposal, editorDraft, normalizeIssueDraft } from '@/lib/kickoff/editor'
import { prepareDelivery } from '@/lib/kickoff/prepare'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { useWorkspace } from '@/lib/workspace-store'
import { useCollab } from '@/lib/collab/store'
import { ask, useAgent } from '@/lib/kickoff/agent'
import { confirmKickoff, receipt } from '@/lib/kickoff/confirm'
import { label as l, applyAnswer, confirmDraft, hasDocumentContext, type Draft, type Arrangement } from '@/lib/kickoff/draft'
import { allDrafts, readDraft, savedFor, saveDraft, kickoffScope, rememberTyping, restoreTyping } from '@/lib/kickoff/storage'
import { invalidSourceMessage, lookup, roster, stale, targetKey, validSource } from '@/lib/kickoff/requirement'
import { preview, type Preview } from '@/lib/kickoff/controller'
import { useEditorSync, type Props } from './use-editor-sync'
import { saveRequirementOnly } from './use-wizard-save'
export type { Props } from './use-editor-sync'

const hasContent = (d: Draft) => !!(d.original.trim() || d.answers.length || d.clarified || hasDocumentContext(d))

export function useWizard(props: Props & { scope: string; close: () => void; onSaved?: () => void }) {
  const { scope, issue, close, onSaved } = props
  const ws = useWorkspace((s) => s.data)
  const agent = useAgent()
  const [d, set] = useState<Draft>(() => {
    if (props.embedded || props.seed) {
      const saved = issue?.id ? savedFor(scope, issue.id) : undefined
      if (saved && !props.draftId) return normalizeIssueDraft(saved, issue)
      return normalizeIssueDraft(restoreTyping(scope, props.draftId, editorDraft(props)), issue)
    }
    return normalizeIssueDraft(savedFor(scope, issue?.id || 0) ?? editorDraft(props), issue)
  })
  const [plan, setPlan] = useState<Preview>()
  const [error, setError] = useState('')
  const [activity, mark] = useState<'clarify' | 'revise' | 'approve' | 'save' | 'other'>()
  const busy = !!activity
  const pending = useRef(false)
  const [autoDiagram, setAutoDiagram] = useState(false)
  const [crewOpen, setCrewOpen] = useState(false)
  useEditorSync(props, d, set, busy, crewOpen, pending)
  useEffect(() => { if (d.result) setCrewOpen(false) }, [d.result])
  const live = useCollab((s) => s.sessions.find((row) => row.id === d.result?.session && row.requirementId === d.savedId))
  const result = d.result && live ? { ...d.result, ...receipt(live) } : d.result
  if (!ws) return null
  const workspace = ws
  let members: ReturnType<typeof roster>
  try { members = roster(d) } catch { return null }
  const { humans, team, state, squad } = members
  const canRetry = result?.status === 'failed' && !result.session
  const reconcile = () => void action(() => confirmKickoff(scope, d, d.digest!))
  const hasOwner = humans.some((h) => h.id === d.owner)
  const title = l('需求助手', 'Requirements assistant')
  const drafts = !props.embedded && !issue && !d.request
    ? allDrafts(scope).filter((row) => !row.issueId && !row.savedId && row.id !== d.id)
    : []

  async function action(work: (check: () => void) => Promise<Draft | void>, kind: NonNullable<typeof activity> = 'other') {
    if (pending.current) return
    pending.current = true; mark(kind); setError('')
    const epoch = generation()
    const check = () => { ensureCurrent(epoch); if (scope !== kickoffScope()) throw stale() }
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
    } finally { pending.current = false; mark(undefined) }
  }
  const advance = (work: () => Promise<Draft> | Draft) => void action(async (check) => { const n = await work(); check(); return saveDraft(scope, n) })
  const syncEditor = (next: Draft) => props.onDraft?.({ title: next.title, acceptance: next.acceptance, original: next.original })

  function switchDraft(id?: string) {
    void action(async (check) => {
      if (d.request || issue) throw stale()
      if (hasContent(d)) await saveDraft(scope, d)
      check()
      const next = id ? readDraft(scope, id) : editorDraft(props)
      if (!next || next.issueId || next.savedId) throw stale()
      setPlan(undefined); setAutoDiagram(false)
      return next
    })
  }
  const patch = (changes: Partial<Draft>) => {
    setError('')
    const next = { ...d, ...changes }
    if ((props.embedded || props.seed) && ['input', 'original', 'title', 'acceptance', 'assumption'].some((k) => k in changes)) {
      try {
        rememberTyping(scope, next)
        if (props.draftId !== d.id) props.onDraftId?.(d.id)
      } catch { setError(l('无法暂存未发送的内容。', 'Unable to retain unsent text.')) }
    }
    set(next)
  }
  function dismiss() {
    if (pending.current) return
    if (!issue && d.savedId && result?.id === d.savedId && props.onOpen) { openIssue(); return }
    if (!hasContent(d) || d.result || d.request) { close(); return }
    void action(async (check) => { await saveDraft(scope, d); check(); close() })
  }
  function clarify(overrideInput?: string) {
    const text = typeof overrideInput === 'string' ? overrideInput : undefined
    void action(async (check) => {
      const staged = text !== undefined ? { ...d, input: text } : d
      const snapshot = await saveDraft(scope, staged)
      check(); set(snapshot)
      const reply = await ask(scope, snapshot, 'clarify', snapshot.input || '')
      check()
      const next = applyAnswer(snapshot, snapshot.input || '', reply)
      if (next.lookup) {
        next.references = await Promise.all(next.targets.map(async (target) => {
          const term = next.lookup!
          try { const proof = await lookup(next, target, term); return { term, key: proof.key, commit: proof.commit } }
          catch { return { term, key: targetKey(target), commit: '' } }
        }))
      }
      check()
      const saved = await saveDraft(scope, next)
      check(); syncEditor(saved)
      return saved
    }, 'clarify')
  }
  function reviseAnswer(index: number, text: string, done: () => void) {
    if (!text.trim() || !d.answers[index] || d.request) return
    void action(async (check) => {
      const answers = d.answers.map((row, i) => (i === index ? { ...row, answer: text.trim() } : row))
      const fresh = clearProposal({ ...d, answers, confirmed: false })
      const reply = await ask(scope, fresh, 'clarify', '', { revisedAnswer: index })
      check()
      if (!reply.acceptance?.trim()) throw Error(l('未能更新验收规则，请重试。', 'Could not update the acceptance criteria. Retry.'))
      const next = { ...applyAnswer(fresh, '', reply), input: d.input }
      const saved = await saveDraft(scope, next)
      check(); setPlan(undefined); setAutoDiagram(false); syncEditor(saved); done()
      return saved
    }, 'revise')
  }
  function approve() {
    void action(async (check) => {
      const saved = await saveDraft(scope, confirmDraft(d))
      check(); setAutoDiagram(true); syncEditor(saved)
      return saved
    }, 'approve')
  }
  function saveOnly() {
    if (!issue || d.request) return
    void action(async (check) => {
      const saved = await saveRequirementOnly(scope, issue, d, workspace, check)
      onSaved?.()
      return saved
    }, 'save')
  }
  function amend() {
    if (d.request) return
    setPlan(undefined); setAutoDiagram(false)
    advance(() => clearProposal({ ...d, confirmed: false }))
  }
  function prepare() {
    if (pending.current || d.request || !d.confirmed) return
    setCrewOpen(true); setPlan(undefined)
    void action(async (check) => {
      set({ ...clearProposal(d), phase: 'people' })
      const next = await prepareDelivery(scope, d, workspace, check, set)
      check()
      if (!next.manual && !next.arrangement && next.unavailable?.length) setError(next.unavailable.at(-1)!)
      return saveDraft(scope, next)
    })
  }
  function start() {
    if (!d.request && !validSource(d.seed?.sourceUrl)) { setError(invalidSourceMessage()); return }
    if (d.phase === 'clarify') prepare()
    else setCrewOpen(true)
  }
  function pause() {
    if (pending.current) return
    if (d.request) { setCrewOpen(false); return }
    void action(async (check) => { const saved = await saveDraft(scope, d); check(); setCrewOpen(false); return saved })
  }
  function review(arrangement?: Arrangement, extra: Partial<Draft> = {}) {
    void action(async (check) => {
      const next: Draft = { ...d, phase: 'preview', manual: !arrangement, arrangement, ...extra }
      const compiled = await preview(next, workspace)
      check()
      const saved = await saveDraft(scope, { ...next, proposalHash: compiled.signature })
      check(); setCrewOpen(true); setPlan(compiled)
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
    d, set, plan, setPlan, scope, issue, managed: !!props.seed, close, workspace, busy, activity, error, setError,
    agent, result, humans, team, state, squad, canRetry, reconcile, hasOwner, title, approve, saveOnly, amend,
    autoDiagram, reviseAnswer, start, prepare, pause, crewOpen, reset: () => switchDraft(), drafts, switchDraft,
    patch, action, advance, dismiss, clarify, review, confirm, openIssue,
  }
}
export type WizardState = NonNullable<ReturnType<typeof useWizard>>
