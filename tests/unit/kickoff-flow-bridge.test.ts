import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  businessCachePrefix,
  businessInput,
  parseBusinessGraph,
  requirementBusinessInput,
  type BusinessGraph,
} from '@/lib/kickoff/business'
import { businessRequest, migrateBusinessGraph, peekCachedBusinessGraph } from '@/lib/kickoff/business-agent'
import { applyAnswer, confirmDraft, controllerInput, draftFor, hasDocumentContext } from '@/lib/kickoff/draft'
import { editorDraft, mergeEditor, normalizeIssueDraft } from '@/lib/kickoff/editor'
import { bindDraftToIssue, kickoffScope, readDraft, saveDraft, savedFor } from '@/lib/kickoff/storage'
import type { Requirement } from '@/lib/mygo'

const storage = new Map<string, string>()
const session = new Map<string, string>()

const makeStorage = (map: Map<string, string>) => ({
  getItem: (k: string) => map.get(k) ?? null,
  setItem: (k: string, v: string) => { map.set(k, v) },
  removeItem: (k: string) => { map.delete(k) },
  clear: () => { map.clear() },
  key: (i: number) => [...map.keys()][i] ?? null,
  get length() { return map.size },
})

const sampleGraph: BusinessGraph = {
  nodes: [
    { id: 's', kind: 'start', title: '提交', detail: '', refs: [], inferred: true },
    { id: 'd', kind: 'decision', title: '审核', detail: '主管确认', refs: ['C1'], inferred: false },
    { id: 'ok', kind: 'success', title: '通过', detail: '', refs: ['C1'], inferred: false },
    { id: 'fail', kind: 'failure', title: '驳回', detail: '', refs: ['C2'], inferred: false },
  ],
  edges: [
    { source: 's', target: 'd', kind: 'next', label: '', refs: [], inferred: true },
    { source: 'd', target: 'ok', kind: 'branch', label: '同意', refs: ['C1'], inferred: false },
    { source: 'd', target: 'fail', kind: 'branch', label: '拒绝', refs: ['C2'], inferred: false },
  ],
}

const baseReq: Requirement = {
  id: 42,
  key: 'RM-42',
  revision: 3,
  versionId: 1,
  parentId: 0,
  title: '导出报表',
  category: 'business',
  direction: '数据',
  state: 'todo',
  priority: 'medium',
  assignee: '',
  labels: [],
  sortOrder: 0,
  squadId: 0,
  workflowId: 0,
  background: '- 用户选择导出时间范围\n- 超过十万行转异步队列',
  scope: '',
  implementation: '',
  acceptance: '支持 CSV 导出\n空结果给出提示',
  sourceUrl: '',
  updatedAt: '',
  latestLog: '',
  projects: [],
}

beforeEach(() => {
  storage.clear()
  session.clear()
  vi.stubGlobal('localStorage', new Proxy(makeStorage(storage), {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: (_, prop) =>
      typeof prop === 'string' && storage.has(prop)
        ? { enumerable: true, configurable: true, value: storage.get(prop) }
        : undefined,
  }))
  vi.stubGlobal('sessionStorage', makeStorage(session))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('decouples documentContext from original and accepts it for confirmation & diagrams', () => {
  const seed = {
    id: 0, versionId: 1, parentId: 0, title: '支付退款', category: 'business', direction: '支付',
    state: 'todo', priority: 'medium', assignee: '', labels: [], squadId: 0, workflowId: 0,
    background: '用户在订单页发起退款', implementation: '', scope: '仅支持原路退回',
    acceptance: '审核通过后原路退回', sourceUrl: '',
  }
  const draft = editorDraft({ seed })
  expect(draft.original).toBe('')
  expect(hasDocumentContext(draft)).toBe(true)
  expect(draft.documentContext?.sections).toBe(2)

  const merged = mergeEditor(
    { ...draft, original: '手动补充的澄清背景' },
    editorDraft({ seed: { ...seed, background: '更新后的背景说明' } }),
  )
  expect(merged.original).toBe('手动补充的澄清背景')
  expect(merged.documentContext?.background).toBe('更新后的背景说明')

  const answered = applyAnswer(draft, '需要主管审核', {
    question: '',
    acceptance: '审核通过后原路退回\n驳回需填写原因',
  })
  const confirmed = confirmDraft(answered)
  expect(confirmed.confirmed).toBe(true)
  expect(controllerInput(confirmed, 'clarify', '')).toContain('用户在订单页发起退款')
  expect(businessInput(confirmed).rules.map((r) => r.id)).toEqual(['A1', 'C1', 'C2'])
})

it('binds a draft UUID to issue-<id> and migrates cached business graph cleanly', async () => {
  const scope = kickoffScope()
  const binding = { provider: 'codex', ref: 'a'.repeat(64) }
  const initial = {
    ...draftFor(''),
    title: baseReq.title,
    acceptance: baseReq.acceptance,
    documentContext: { background: baseReq.background, sections: 1 },
    clarified: true,
    confirmed: true,
  }
  const saved = await saveDraft(scope, initial)
  const oldReq = businessRequest(saved, scope, binding)
  const validated = parseBusinessGraph(JSON.stringify(sampleGraph), oldReq.rules)
  storage.set(oldReq.key, JSON.stringify({ fingerprint: oldReq.fingerprint, graph: JSON.stringify(validated) }))

  const bound = await bindDraftToIssue(scope, saved.id, baseReq.id, baseReq.revision ?? 1)
  expect(bound?.id).toBe('issue-42')
  expect(bound?.issueId).toBe(42)
  expect(bound?.revision).toBe(3)
  expect(readDraft(scope, saved.id)).toBeUndefined()
  expect(savedFor(scope, 42)?.id).toBe('issue-42')

  const migrated = migrateBusinessGraph(scope, saved.id, bound!, binding.provider, binding.ref)
  expect(migrated).toBe(true)
  const oldPrefix = businessCachePrefix(scope, saved.id)
  expect([...storage.keys()].some((k) => k.startsWith(oldPrefix))).toBe(false)

  const newReq = businessRequest(bound!, scope, binding)
  expect(peekCachedBusinessGraph(newReq.key, newReq.fingerprint, newReq.rules)).toEqual(validated)
})

it('builds requirementBusinessInput from acceptance or body fallback and blocks leaks/oversize', () => {
  const fromAc = requirementBusinessInput(baseReq)
  expect(fromAc.rules).toEqual([
    { id: 'C1', question: '', answer: '支持 CSV 导出' },
    { id: 'C2', question: '', answer: '空结果给出提示' },
  ])
  const fromBody = requirementBusinessInput({ ...baseReq, acceptance: '' })
  expect(fromBody.rules).toEqual([
    { id: 'C1', question: '', answer: '用户选择导出时间范围' },
    { id: 'C2', question: '', answer: '超过十万行转异步队列' },
  ])
  expect(() => requirementBusinessInput({ ...baseReq, acceptance: 'password=secret' })).toThrow()
  expect(() => requirementBusinessInput({ ...baseReq, acceptance: '/Users/dev/secret' })).toThrow()
  expect(() => requirementBusinessInput({ ...baseReq, acceptance: 'a'.repeat(48000) })).toThrow()
  expect(() => requirementBusinessInput({ ...baseReq, acceptance: '', background: '', scope: '', implementation: '' })).toThrow()
})

it('normalizes legacy pre-filled issue drafts to empty original with documentContext', () => {
  const legacy = {
    ...draftFor([baseReq.title, baseReq.background, baseReq.scope, baseReq.implementation].filter(Boolean).join('\n'), baseReq),
  }
  const normalized = normalizeIssueDraft(legacy, baseReq)
  expect(normalized.original).toBe('')
  expect(normalized.documentContext?.background).toBe(baseReq.background)
  expect(normalized.documentContext?.sections).toBe(1)

  const customNote = { ...draftFor('仅检查异步导出重试逻辑', baseReq) }
  expect(normalizeIssueDraft(customNote, baseReq).original).toBe('仅检查异步导出重试逻辑')

  const clarified = { ...legacy, clarified: true, answers: [{ question: '格式？', answer: 'CSV' }] }
  expect(normalizeIssueDraft(clarified, baseReq).original).toBe(legacy.original)
})
