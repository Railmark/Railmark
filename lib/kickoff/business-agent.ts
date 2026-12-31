import { isDesktopRuntime } from '../cloud/runtime'
import { generation, ensureCurrent } from '../cloud/scope'
import { Automation } from '../mygo-automation'
import { sha256Hex } from '../orchestration/hash'
import { bindingFor, kickoffWaitSeconds } from './agent'
import { businessCachePrefix, businessInput, parseBusinessGraph, type BusinessGraph } from './business'
import { label as l, type Draft } from './draft'
import { kickoffScope, readDraft } from './storage'

type Binding = NonNullable<ReturnType<typeof bindingFor>>
export function businessRequest(d: Draft, scope: string, binding: Binding) {
  const { rules, payload } = businessInput(d)
  const { provider, ref } = binding
  const key = businessCachePrefix(scope, d.id) + sha256Hex(JSON.stringify([provider, ref]))
  // Ignore delivery-only changes (draft versions keep advancing after confirmation).
  const fingerprint = sha256Hex(JSON.stringify([key, d.issueId, d.revision, d.original, d.acceptance, payload]))
  return { id: d.id, scope, key, provider, ref, fingerprint, rules, payload }
}

type Request = ReturnType<typeof businessRequest>
const pending = new Map<string, Promise<BusinessGraph>>()
const failed = new Set<string>()

function checkCurrent(request: Request) {
  const { scope, id, fingerprint } = request
  const agent = bindingFor(scope)
  const saved = readDraft(scope, id)
  if (isDesktopRuntime() && scope === kickoffScope() && saved && agent) {
    const checked = businessRequest(saved, scope, agent)
    if (checked.fingerprint === fingerprint) return checked
  }
  throw Error(l('需求或绑定已更新，请重新打开。', 'The requirement or Agent changed. Reopen the draft.'))
}

function cached({ key, fingerprint, rules }: Request) {
  try {
    const result = JSON.parse(localStorage.getItem(key) || 'null')
    if (result?.fingerprint === fingerprint) return parseBusinessGraph(result.graph, rules)
  } catch {
    // Invalid cache entries aren't trusted as evidence or as permission to call the model.
  }
}

async function generate(request: Request, epoch: number) {
  const { provider, ref, payload, key, fingerprint, rules } = request
  let timer: number | undefined
  try {
    // A lost bridge reply must not leave retries disabled.
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(Error('timeout')), kickoffWaitSeconds * 1000)
    })
    const raw = await Promise.race([Automation.kickoffTurn(provider, ref, payload), timeout])
    ensureCurrent(epoch)
    checkCurrent(request)
    const graph = parseBusinessGraph(raw, rules)
    try {
      localStorage.setItem(key, JSON.stringify({ fingerprint, graph: JSON.stringify(graph) }))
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

export async function loadBusinessGraph(snapshot: Request, mode: 'read' | 'auto' | 'retry') {
  const request = checkCurrent(snapshot)
  const graph = cached(request)
  if (graph) return graph
  const epoch = generation()
  const key = epoch + ':' + request.fingerprint
  const running = pending.get(key)
  if (running) return running
  if (mode !== 'retry' && failed.has(request.fingerprint))
    throw Error(l('上次生成失败，可重试或继续安排开工。', 'Generation failed. Retry or continue to kickoff.'))
  if (mode === 'read') return
  const result = generate(request, epoch).finally(() => pending.delete(key))
  pending.set(key, result)
  return result
}
