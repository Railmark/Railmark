import { expect, it } from 'vitest'
import { businessInput, parseBusinessGraph, type BusinessGraph } from '@/lib/kickoff/business'
import { businessLayout } from '@/lib/kickoff/business-layout'
import { draftFor } from '@/lib/kickoff/draft'

const d = {
  ...draftFor('用户的原始描述'), title: '审核申请', acceptance: '审核通过后归档\n\n不通过可重新提交',
  answers: [{ question: '谁能审核？', answer: '主管', topic: 'private topic' }],
  assumption: '可能要管理员', confirmed: true, clarified: true,
}
const { rules } = businessInput(d)
const graph: BusinessGraph = {
  nodes: [
    { id: 's', kind: 'start', title: '提交申请', detail: '', refs: [], inferred: true },
    { id: 'd', kind: 'decision', title: '审核通过？', detail: '主管审核', refs: ['A1'], inferred: false },
    { id: 'a', kind: 'success', title: '归档', detail: '', refs: ['C1'], inferred: false },
    { id: 'r', kind: 'failure', title: '驳回', detail: '', refs: ['C2'], inferred: false },
  ],
  edges: [
    { source: 's', target: 'd', kind: 'next', label: '', refs: [], inferred: true },
    { source: 'd', target: 'a', kind: 'branch', label: '通过', refs: ['C1'], inferred: false },
    { source: 'd', target: 'r', kind: 'branch', label: '驳回', refs: ['C2'], inferred: false },
    { source: 'r', target: 's', kind: 'return', label: '重新提交', refs: ['C2'], inferred: false },
  ],
}
const parse = (g: unknown) => parseBusinessGraph(JSON.stringify(g), rules)

it('only projects reviewed question/answer pairs and nonempty acceptance clauses', () => {
  const { payload } = businessInput(d)
  expect(JSON.parse(payload).data).toEqual({
    title: '审核申请',
    rules: [
      { id: 'A1', question: '谁能审核？', answer: '主管' },
      { id: 'C1', question: '', answer: '审核通过后归档' },
      { id: 'C2', question: '', answer: '不通过可重新提交' },
    ],
  })
  expect(payload).not.toMatch(/原始描述|private topic|管理员/)
  expect(businessInput({ ...d, answers: [] }).rules[0].id).toBe('C1')
  for (const pending of [{ confirmed: false }, { clarified: false }, { question: '待决定' }, { input: '未提交' }])
    expect(() => businessInput({ ...d, ...pending })).toThrow()
  for (const answer of ['password=example', '/Users/me/secret', 'const secret = 1', 'x'.repeat(48000)])
    expect(() => businessInput({ ...d, answers: [{ question: '谁？', answer }] })).toThrow()
})

it('rejects malformed, structurally unsafe and ungrounded diagrams from either the model or the cache', () => {
  expect(parse(graph)).toEqual(graph)
  expect(() => parse({ ...graph, steps: [] })).toThrow()
  expect(() => parseBusinessGraph('not JSON', rules)).toThrow()
  const changes: ((g: BusinessGraph) => unknown)[] = [
    g => g.nodes[2].id = 's',
    g => g.nodes[2].detail = '/Users/me/secret',
    g => g.nodes[2].title = 'function test() { }',
    g => g.nodes[0].inferred = false,
    g => g.nodes[2].refs = ['A2'],
    g => g.nodes[2].refs = ['C1', 'C1'],
    g => g.nodes.push({ ...g.nodes[2], id: 'unreachable' }),
    g => g.nodes.push(...g.nodes, ...g.nodes, ...g.nodes, ...g.nodes),
    g => g.nodes.forEach(n => n.inferred = true),
    g => g.edges.push(g.edges[1]),
    g => g.edges[0].target = 'missing',
    g => g.edges[1].target = 's',
    g => g.edges[1].refs = ['C3'],
    g => g.edges[1].label = '驳回',
    g => g.edges[2].target = 'd',
    g => g.edges[3].target = 'a',
    g => g.edges[3].kind = 'next',
    g => g.edges.shift(),
  ]
  for (const change of changes) {
    const copy = structuredClone(graph)
    change(copy)
    expect(() => parse(copy), String(change)).toThrow()
  }
})

it('places every node distinctly, routes the return and preserves reconverging branches at both widths', () => {
  const joined = structuredClone(graph)
  joined.nodes[3].kind = 'action'
  joined.edges[3] = { ...joined.edges[3], target: 'a', kind: 'next', label: '' }
  for (const g of [graph, joined]) {
    for (const narrow of [false, true]) {
      const layout = businessLayout(parse(g), narrow)
      expect(new Set([...layout.positions.values()].map(p => JSON.stringify(p))).size).toBe(g.nodes.length)
      expect(layout.lines.map(line => line.edge)).toEqual(g.edges)
      for (const line of layout.lines) {
        expect(line.path).toMatch(/^M.+L/)
        expect(line.label.length).toBeGreaterThan(0)
      }
    }
  }
})
