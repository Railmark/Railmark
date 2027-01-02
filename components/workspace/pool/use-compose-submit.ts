import { useRef, type RefObject } from 'react'
import type { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { generation } from '@/lib/cloud/scope'
import { bindingFor } from '@/lib/kickoff/agent'
import { migrateBusinessGraph } from '@/lib/kickoff/business-agent'
import { bindDraftToIssue } from '@/lib/kickoff/storage'
import type { Version } from '@/lib/mygo'
import type { RequirementType } from '@/lib/requirement-type'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { resolveDate, type Method } from './planning'
import { readPoolDrafts, savePoolDrafts, type PoolDraft } from './pool-compose-draft'

const clean = (value: string) => value.replace(/^[\s\u200b-\u200d\ufeff]+|[\s\u200b-\u200d\ufeff]+$/gu, '')

export interface SubmitParams {
  form: ReturnType<typeof useRequirementDraft>
  type: RequirementType
  direction?: string
  version?: Version
  date: string
  method: Method
  invalid: boolean
  noTitle: boolean
  noBody: boolean
  pending: boolean
  created: boolean
  conflict: boolean
  storageKey?: string
  others: PoolDraft[]
  scope: string
  assistantId?: string
  snapshot: () => PoolDraft
  retry: RefObject<{ draft: SubmitParams['form']['draft']; links: SubmitParams['form']['links']; decision?: { range: string; method: Method }; key?: string }>
  titleRef: RefObject<HTMLInputElement | null>
  paperRef: RefObject<HTMLDivElement | null>
  island: {
    enabled: boolean
    submitted: () => boolean
    showPaper: () => void
    showProperties: () => void
    reset: () => void
  }
  setAttempted: (v: boolean) => void
  setAttributes: (v: boolean) => void
  setPersisted: (v: boolean) => void
  setPendingRefresh: (v: boolean) => void
  setCreated: (v: boolean) => void
  onCreated: (id: number, refreshed: boolean) => void
}

export function useComposeSubmit(params: SubmitParams) {
  const {
    form, type, direction, version, date, method, invalid, noTitle, noBody,
    pending, created, conflict, storageKey, others, scope, assistantId, snapshot,
    retry, titleRef, paperRef, island, setAttempted, setAttributes, setPersisted,
    setPendingRefresh, setCreated, onCreated,
  } = params

  return async function create() {
    if (pending || created || conflict || island.submitted()) return
    setAttempted(true)
    if (noTitle || !direction || noBody) {
      setAttributes(false)
      island.showPaper()
      requestAnimationFrame(() => {
        const field = noTitle
          ? titleRef.current
          : paperRef.current?.querySelector<HTMLElement>(!direction ? '[data-business-line]' : '[contenteditable=true]')
        field?.focus({ preventScroll: true })
        if (field?.isContentEditable) {
          const first = field.querySelector('p')
          if (first) window.getSelection()?.collapse(first, 0)
        }
        const target = noBody && direction && !noTitle ? paperRef.current?.querySelector('[data-body-error]') : field
        target?.scrollIntoView({ block: 'nearest' })
      })
      return
    }
    if ((form.draft.versionId && !version) || (invalid && !method)) {
      if (island.enabled) island.showProperties()
      else setAttributes(true)
      return
    }
    const token = generation()
    const key = retry.current.key ??= crypto.randomUUID()
    setPersisted(savePoolDrafts(storageKey, [snapshot(), ...others]))
    const id = await form.save(input => WorkspaceAdapter.saveRequirement({
      ...input,
      title: clean(input.title),
      category: type,
      direction,
      plannedDate: resolveDate(date, version, method),
    }, key))
    if (!id || generation() !== token) return
    const saved = readPoolDrafts(storageKey)
    if (saved.some(row => row.retryKey === key)) savePoolDrafts(storageKey, saved.filter(row => row.retryKey !== key))
    retry.current.key = undefined
    setPendingRefresh(true)
    setCreated(true)

    // Reload FIRST so we obtain the server-assigned revision before binding the draft
    // and migrating its cached business flow graph to key 'issue-' + id.
    const refreshed = await useWorkspace.getState().reload().then(() => true, () => false)
    if (assistantId && island.enabled && scope) {
      try {
        const createdIssue = useWorkspace.getState().data?.requirements.find(r => r.id === id)
        const revision = createdIssue?.revision ?? 1
        const bound = await bindDraftToIssue(scope, assistantId, id, revision)
        const binding = bindingFor(scope)
        if (bound && binding) {
          migrateBusinessGraph(scope, assistantId, bound, binding.provider, binding.ref)
        }
      } catch {
        // Optional diagram migration must never block navigation to the committed requirement.
      }
    }
    island.reset()
    if (generation() === token) {
      setPendingRefresh(false)
      onCreated(id, refreshed)
    }
  }
}

export const useComposeRetryRef = (initial: {
  draft: SubmitParams['form']['draft']
  links: SubmitParams['form']['links']
  decision?: { range: string; method: Method }
  key?: string
}) => useRef(initial)
