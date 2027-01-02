import { isDesktopRuntime } from '../cloud/runtime'
import { generation, ensureCurrent } from '../cloud/scope'
import type { Requirement } from '../mygo'
import { Automation } from '../mygo-automation'
import { sha256Hex } from '../orchestration/hash'
import { useWorkspace } from '../workspace-store'
import { bindingFor, kickoffWaitSeconds } from './agent'
import {
  businessCachePrefix,
  businessInput,
  notifyDiagramChange,
  parseBusinessGraph,
  requirementBusinessInput,
  type BusinessGraph,
  type BusinessRule,
} from './business'
import { label as l, type Draft } from './draft'
import { kickoffScope, readDraft } from './storage'

type Binding = NonNullable<ReturnType<typeof bindingFor>>
type BaseRequest = {
  scope: string
  key: string
  provider: string
  ref: string
  fingerprint: string
  rules: BusinessRule[]
  payload: string
}
export type DraftBusinessRequest = BaseRequest & { kind: 'draft'; id: string }
export type IssueBusinessRequest = BaseRequest & { kind: 'issue'; id: number; revision?: number }

export function businessRequest(d: Draft, scope: string, binding: Binding): DraftBusinessRequest {
  const { rules, payload } = businessInput(d)
  const { provider, ref } = binding
  const key = businessCachePrefix(scope, d.id) + sha256Hex(JSON.stringify([provider, ref]))
  // Ignore delivery-only changes (draft versions keep advancing after confirmation).
  const fingerprint = sha256Hex(
    JSON.stringify([key, d.issueId, d.revision, d.original, d.documentContext, d.acceptance, payload]),
  )
  return { kind: 'draft', id: d.id, scope, key, provider, ref, fingerprint, rules, payload }
}

export function issueBusinessRequest(requirement: Requirement, scope: string, binding: Binding): IssueBusinessRequest {
  const { rules, payload } = requirementBusinessInput(requirement)
  const { provider, ref } = binding
  const key = businessCachePrefix(scope, 'issue-' + requirement.id) + sha256Hex(JSON.stringify([provider, ref]))
  const fingerprint = sha256Hex(JSON.stringify([key, requirement.revision, payload]))
  return { kind: 'issue', id: requirement.id, revision: requirement.revision, scope, key, provider, ref, fingerprint, rules, payload }
}

const pending = new Map<string, Promise<BusinessGraph>>()
const failed = new Set<string>()

function checkDraftCurrent(request: DraftBusinessRequest) {
  const { scope, id, fingerprint } = request
  const agent = bindingFor(scope)
  const saved = readDraft(scope, id)
  if (isDesktopRuntime() && scope === kickoffScope() && saved && agent) {
    const checked = businessRequest(saved, scope, agent)
    if (checked.fingerprint === fingerprint) return checked
  }
  throw Error(l('需求或绑定已更新，请重新打开。', 'The requirement or Agent changed. Reopen the draft.'))
}

function checkIssueCurrent(request: IssueBusinessRequest) {
  const { scope, id, revision, fingerprint } = request
  const agent = bindingFor(scope)
  const live = useWorkspace.getState().data?.requirements.find((r) => r.id === id)
  if (isDesktopRuntime() && scope === kickoffScope() && live && agent && live.revision === revision) {
    const checked = issueBusinessRequest(live, scope, agent)
    if (checked.fingerprint === fingerprint) return checked
  }
  throw Error(l('需求或绑定已更新，请刷新后重试。', 'The requirement or Agent changed. Refresh and retry.'))
}

export function peekCachedBusinessGraph(key: string, fingerprint: string, rules: BusinessRule[]): BusinessGraph | undefined {
  try {
    const result = JSON.parse(localStorage.getItem(key) || 'null')
    if (result?.fingerprint === fingerprint) return parseBusinessGraph(result.graph, rules)
  } catch {
    // Invalid cache entries aren't trusted as evidence or as permission to call the model.
  }
  return undefined
}

export function migrateBusinessGraph(scope: string, fromId: string, boundDraft: Draft, provider: string, ref: string): boolean {
  if (!fromId || fromId === boundDraft.id) return false
  const oldPrefix = businessCachePrefix(scope, fromId)
  const bindingHash = sha256Hex(JSON.stringify([provider, ref]))
  const oldKey = oldPrefix + bindingHash
  let migrated = false
  try {
    const raw = localStorage.getItem(oldKey)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.graph) {
        const next = businessRequest(boundDraft, scope, { provider, ref })
        const graph = parseBusinessGraph(parsed.graph, next.rules)
        localStorage.setItem(next.key, JSON.stringify({ fingerprint: next.fingerprint, graph: JSON.stringify(graph) }))
        migrated = true
      }
    }
  } catch {
    // Corrupted or unconfirmed source cache is simply dropped cleanly below.
  }
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(oldPrefix)) localStorage.removeItem(key)
  }
  if (migrated) notifyDiagramChange()
  return migrated
}

async function generate(request: BaseRequest, check: () => BaseRequest, epoch: number) {
  const { provider, ref, payload, key, fingerprint, rules } = request
  let timer: number | undefined
  try {
    // A lost bridge reply must not leave retries disabled.
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(Error('timeout')), kickoffWaitSeconds * 1000)
    })
    const raw = await Promise.race([Automation.kickoffTurn(provider, ref, payload), timeout])
    ensureCurrent(epoch)
    check()
    const graph = parseBusinessGraph(raw, rules)
    try {
      localStorage.setItem(key, JSON.stringify({ fingerprint, graph: JSON.stringify(graph) }))
      notifyDiagramChange()
    } catch {
      // A full local cache must not prevent reading the diagram.
    }
    failed.delete(fingerprint)
    return graph
  } catch {
    // Diagram failures never invalidate the verified Agent used by the wizard.
    failed.add(fingerprint)
    if (failed.size > 64) failed.delete(failed.values().next().value!)
    throw Error(l('业务流程图生成失败，可重试或继续安排开工。', 'Could not generate the diagram. Retry or continue to kickoff.'))
  } finally {
    window.clearTimeout(timer)
  }
}

async function loadGraph(request: BaseRequest, check: () => BaseRequest, mode: 'read' | 'auto' | 'retry') {
  const checked = check()
  const graph = peekCachedBusinessGraph(checked.key, checked.fingerprint, checked.rules)
  if (graph) return graph
  const epoch = generation()
  const key = epoch + ':' + checked.fingerprint
  const running = pending.get(key)
  if (running) return running
  if (mode !== 'retry' && failed.has(checked.fingerprint))
    throw Error(l('上次生成失败，可重试或继续安排开工。', 'Generation failed. Retry or continue to kickoff.'))
  if (mode === 'read') return
  const result = generate(checked, check, epoch).finally(() => pending.delete(key))
  pending.set(key, result)
  return result
}

export async function loadBusinessGraph(snapshot: DraftBusinessRequest, mode: 'read' | 'auto' | 'retry') {
  return loadGraph(snapshot, () => checkDraftCurrent(snapshot), mode)
}

export async function loadIssueBusinessGraph(snapshot: IssueBusinessRequest, mode: 'read' | 'auto' | 'retry') {
  return loadGraph(snapshot, () => checkIssueCurrent(snapshot), mode)
}
