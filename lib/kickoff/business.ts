import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import type { Requirement } from '../mygo'
import { appLocale } from '../i18n'
import { sha256Hex } from '../orchestration/hash'
import { hasDocumentContext, label as l, type Draft } from './draft'

export type BusinessRule = { id: string; question: string; answer: string }
type Evidence = { inferred: boolean; refs: string[] }
export type BusinessNode = Evidence & {
  id: string
  kind: 'start' | 'action' | 'decision' | 'success' | 'stop' | 'failure'
  title: string
  detail: string
}
export type BusinessEdge = Evidence & {
  source: string
  target: string
  kind: 'next' | 'branch' | 'return'
  label: string
}
export type BusinessGraph = { nodes: BusinessNode[]; edges: BusinessEdge[] }

export const DIAGRAM_EVENT = 'railmark:kickoff-diagram'
export function notifyDiagramChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DIAGRAM_EVENT))
}

export const businessCachePrefix = (scope: string, id: string) =>
  'railmark.kickoff.diagram.v1:' + sha256Hex(JSON.stringify([scope, id])) + ':'

export function discardBusinessGraph(scope: string, id: string) {
  const prefix = businessCachePrefix(scope, id)
  let removed = false
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(prefix)) {
      localStorage.removeItem(key)
      removed = true
    }
  }
  if (removed) notifyDiagramChange()
}

export function acceptanceLines(acceptance: string) {
  return acceptance.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
}

function finalizeBusinessPayload(title: string, rules: BusinessRule[], extraValues: string[] = []) {
  const payload = JSON.stringify({ operation: 'diagram', confirmed: true, language: appLocale, data: { title, rules } })
  if (new TextEncoder().encode(payload).length > 48000) throw Error(l('规则过长，无法生成流程图。', 'Rules exceed the diagram limit.'))
  if (
    !rules.length ||
    rules.some(({ question, answer }) => typeof question !== 'string' || typeof answer !== 'string' || !answer.trim()) ||
    [title, ...extraValues, ...rules.flatMap(r => [r.question, r.answer])].some(value => detectMachineLeakReason(value))
  ) throw Error(l('请核对已确认的规则，移除源码、凭据或本机路径。', 'Check the rules for code, credentials or local paths.'))
  return { payload, rules }
}

export function businessInput(d: Draft) {
  if (
    d.confirmed !== true || d.clarified !== true || !d.id || !d.title.trim() ||
    (!d.original.trim() && !hasDocumentContext(d) && !d.issueId && !d.title.trim()) ||
    !d.acceptance.trim() || d.question.trim() || d.input?.trim()
  ) throw Error(l('请先确认需求', 'Confirm the requirement first.'))

  // Project links, repository evidence, candidate staffing, pending suggestions and
  // agent-generated assumptions never enter this second, read-only request.
  const rules: BusinessRule[] = d.answers.map(({ question, answer }, i) => ({ id: 'A' + (i + 1), question, answer }))
  acceptanceLines(d.acceptance).forEach((answer, i) => {
    rules.push({ id: 'C' + (i + 1), question: '', answer })
  })
  return finalizeBusinessPayload(d.title, rules, [d.acceptance])
}

export function requirementBusinessInput(requirement: Requirement) {
  const title = requirement.title.trim()
  if (!title) throw Error(l('请先填写需求标题', 'Enter a requirement title first.'))
  let lines = acceptanceLines(requirement.acceptance)
  if (!lines.length) {
    const body = [requirement.background, requirement.scope, requirement.implementation].filter(Boolean).join('\n')
    lines = body
      .split(/\r?\n/)
      .map(line => line.trim().replace(/^([-*•]|\d+[.)、])\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 24)
  }
  if (!lines.length) throw Error(l('请先补充验收条件或正文要点。', 'Add acceptance criteria or key body points first.'))
  const rules: BusinessRule[] = lines.map((answer, i) => ({ id: 'C' + (i + 1), question: '', answer }))
  return finalizeBusinessPayload(title, rules, [requirement.acceptance])
}

function valid(value: unknown): asserts value {
  if (!value) throw Error(l('业务流程图格式或依据无效', 'Invalid business diagram or rule source.'))
}
function fields(value: unknown, names: string[]) {
  valid(value && typeof value === 'object' && !Array.isArray(value))
  valid(Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name)))
}
function plain(text: string, max: number) {
  valid(typeof text === 'string' && text.length <= max && !/[\p{Cc}\p{Bidi_Control}]/u.test(text) && !detectMachineLeakReason(text))
  return text.trim()
}

// Validate both fresh replies and the local cache. Only recognized fields can
// reach the renderer. All source text comes from the confirmed draft.
export function parseBusinessGraph(raw: string, rules: BusinessRule[]): BusinessGraph {
  valid(typeof raw === 'string' && new TextEncoder().encode(raw).length <= 48000)
  const graph: BusinessGraph = JSON.parse(raw)
  fields(graph, ['nodes', 'edges'])
  const { nodes, edges } = graph
  valid(Array.isArray(nodes) && nodes.length >= 2 && nodes.length <= 16)
  valid(Array.isArray(edges) && edges.length >= nodes.length - 1 && edges.length <= 32)

  const ids = new Set<string>()
  const allowed = new Set(rules.map(rule => rule.id))
  function evidence(item: Evidence) {
    valid(typeof item.inferred === 'boolean' && Array.isArray(item.refs) && (item.inferred || item.refs.length))
    valid(item.refs.every(ref => allowed.has(ref)) && new Set(item.refs).size === item.refs.length)
  }
  for (const node of nodes) {
    fields(node, ['id', 'kind', 'title', 'detail', 'inferred', 'refs'])
    valid(typeof node.id === 'string' && /^[a-zA-Z][\w-]{0,30}$/.test(node.id) && !ids.has(node.id) && !detectMachineLeakReason(node.id))
    ids.add(node.id)
    valid(['start', 'action', 'decision', 'success', 'stop', 'failure'].includes(node.kind))
    node.title = plain(node.title, 24)
    node.detail = plain(node.detail, 50)
    valid(node.title)
    evidence(node)
  }
  const starts = nodes.filter(node => node.kind === 'start')
  valid(starts.length === 1 && nodes.some(node => !node.inferred))

  const seen = new Set<string>()
  for (const edge of edges) {
    fields(edge, ['source', 'target', 'kind', 'label', 'inferred', 'refs'])
    valid(ids.has(edge.source) && ids.has(edge.target) && edge.source !== edge.target)
    const key = edge.source + ':' + edge.target
    valid(!seen.has(key))
    seen.add(key)
    valid(['next', 'branch', 'return'].includes(edge.kind))
    edge.label = plain(edge.label, 12)
    valid(edge.kind === 'next' ? !edge.label : !!edge.label)
    evidence(edge)
  }

  // A return must lead to an ancestor. Ordinary edges form a connected DAG,
  // so retries cannot turn into an unbounded layout or hide disconnected nodes.
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    const out = edges.filter(edge => edge.source === node.id)
    if (node.kind === 'decision') {
      valid(out.length >= 2 && out.length <= 4 && out.every(e => e.kind === 'branch'))
      valid(new Set(out.map(e => e.label.toLowerCase())).size === out.length)
    } else if (node.kind === 'start' || node.kind === 'action') {
      valid(out.length === 1 && out[0].kind === 'next')
    } else valid(!out.length || (out.length === 1 && out[0].kind === 'return'))
    children.set(node.id, out.filter(e => e.kind !== 'return').map(e => e.target))
  }
  const visiting = new Set<string>()
  const descendants = new Map<string, Set<string>>()
  function visit(id: string): Set<string> {
    valid(!visiting.has(id))
    const known = descendants.get(id)
    if (known) return known
    visiting.add(id)
    const result = new Set<string>()
    for (const child of children.get(id)!) {
      result.add(child)
      for (const target of visit(child)) result.add(target)
    }
    visiting.delete(id)
    descendants.set(id, result)
    return result
  }
  valid(visit(starts[0].id).size === nodes.length - 1)
  for (const edge of edges) if (edge.kind === 'return') valid(descendants.get(edge.target)?.has(edge.source))
  return graph
}
