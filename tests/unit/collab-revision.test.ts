import { expect, it } from 'vitest'
import { parseOutcome, publish, type Outcome } from '@/lib/collab/documents'
import { reply } from '@/lib/collab/relay'
import { revise } from '@/lib/collab/revision'
import type { CollabSession, DocKind } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'

const req = { id: 1, title: '对账', background: '第一行\n第二行', scope: '门店', acceptance: '原条件\n第二项' } as Requirement
const result: Outcome = { summary: '修订说明', unverifiedItems: ['移动端'], replacement: '按日对账' }

function fixture(kind: DocKind) {
  const s: CollabSession = {
    id: 's', name: '协作', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, stageIndex: 1,
    stages: [{ title: '分析', actorId: 1, slot: 'clarifier' }, { title: '审核', actorId: 2, slot: 'spec_reviewer' }],
    status: 'blocked', gate: { id: 'g', ownerActorId: 3, reason: '待裁定', kind: 'redteam' },
    updatedAt: '', revision: 2, docs: [], comments: [], assets: [],
    messages: [{ id: 'p', actorId: 1, type: 'plan', stageIndex: 0, text: '按批注修订', createdAt: '' }],
  }
  const doc = publish(s, req, 1, kind, {
    ...result, requirements: ['另一条'], defects: ['记录缺失'], results: ['通过', '通过'], evidence: ['实测记录'],
    reports: ['api · 通过 TestAC1, TestAC2'],
  })
  return { ...s, docs: [doc] }
}

it('保留旧文档与裁定记录，修订后重新进入红队', () => {
  const s = fixture('requirement')
  const before = structuredClone(s)
  const next = revise(s, req, 1, s.docs[0].id, 'R1', result)
  expect(s).toEqual(before)
  expect(next.gate).toBeUndefined()
  expect(next.stageIndex).toBe(1)
  expect(next.status).toBe('running')
  const doc = next.docs[1]
  expect(doc.version).toBe(2)
  expect(doc.markdown).toContain('| R1 | 对账 | 需求原文 | 已被 R3 修正 |')
  expect(doc.markdown).toContain('| R3 | 按日对账 | 修正 R1 | 有效 |')
  expect(doc.baseline?.[0].revisedBy).toBe('R3')
  expect(next.messages.at(-1)).toMatchObject({ type: 'human', actorId: 3, returnTo: 1 })
  expect(next.messages.at(-2)).toMatchObject({
    type: 'summary', stageIndex: 0, actorId: 1, docId: doc.id, unverifiedItems: ['移动端'],
  })
  expect(() => revise(next, req, 1, s.docs[0].id, 'R1', result)).toThrow()
  expect(() => revise(next, req, 1, doc.id, 'R1', result)).toThrow()
})

it('替换目标段落或验收条目，保留其他段落的原始 Markdown', () => {
  const s = fixture('requirement')
  const doc = s.docs[0]
  const paragraph = revise(s, req, 1, doc.id, '3', result).docs[1]
  expect(paragraph.markdown).toBe(doc.markdown.replace('第一行\n第二行', '按日对账'))
  const ac = revise(s, req, 1, doc.id, 'AC1', { ...result, replacement: '按日|按月' }).docs[1]
  expect(ac.markdown).toBe(doc.markdown.replace('原条件', '按日&#124;按月'))
  expect(ac.acceptance).toEqual(['按日|按月', '第二项'])
  expect(() => revise(s, req, 1, doc.id, 'AC3', result)).toThrow()
  expect(() => revise(s, req, 1, doc.id, '1', result)).toThrow()
  expect(() => revise(s, req, 1, doc.id, '3', { ...result, replacement: '内容\n## 新标题' })).toThrow()
  expect(parseOutcome(JSON.stringify(result)).replacement).toBe('按日对账')
})

it('报告 AC 只改实测结论，缺少证据时保留未实测标记', () => {
  const s = fixture('report')
  const doc = s.docs[0]
  const next = revise(s, req, 1, doc.id, 'AC1', result)
  expect(next.docs[1].markdown).toBe(doc.markdown.replace('| AC1 | 原条件 | 通过 · TestAC1 |', '| AC1 | 原条件 | 未实测 |')
    .replace('## 未核对项\n\n移动端', '## 未核对项\n\n移动端\nAC1 未实测'))
  expect(next.messages.at(-1)?.unverifiedItems).toContain('AC1 未实测')
  const defect = revise(s, req, 1, doc.id, 'D1', result).docs[1]
  expect(defect.markdown).toBe(doc.markdown.replace('- D1 记录缺失', '- D1 按日对账'))
})

it('新版需求不能沿用旧报告，明确重测后才能通过', () => {
  const session = fixture('requirement')
  session.stages[1].slot = 'architect'
  session.stages.push({ title: '测试', slot: 'tester', actorId: 4 }, { title: '验收', slot: 'review', actorId: 3 })
  session.stageIndex = 3
  session.gate!.kind = 'acceptance'
  session.docs.push(publish(session, req, 4, 'report', { ...result }))
  const revised = revise(session, req, 1, session.docs[0].id, 'AC1', result)
  for (const action of [undefined, 'accept'] as const)
    expect(() => reply(revised, 3, '验收通过', action, false, [], req)).toThrow('重新测试')
  expect(reply(revised, 3, '重测', 'retest', false, [], req)).toMatchObject({ stageIndex: 2, status: 'running' })
  revised.docs.push(publish(revised, req, 4, 'report', { ...result }))
  expect(reply(revised, 3, '验收通过', 'accept', false, [], req).status).toBe('completed')
  expect(() => reply(revised, 3, '验收通过', 'accept', false, [], { ...req, revision: 7 })).toThrow('重新测试')
})

it('首次提炼与签署条件不同也绑定独立版本，后续修订不能沿用旧证据', () => {
  const s = fixture('requirement')
  s.docs[0] = publish({ ...s, docs: [] }, req, 1, 'requirement', { ...result, acceptance: ['每月对账'] })
  const evidence = { ...result, results: ['通过'], reports: ['api · 通过 TestAC1V1'] }
  expect(publish(s, req, 4, 'report', evidence).markdown).toContain('通过 · TestAC1V1')
  const changed = revise(s, req, 1, s.docs[0].id, 'AC1', result)
  expect(publish(changed, req, 4, 'report', evidence).markdown).toContain('| AC1 | 按日对账 | 未实测 |')
})

it('只认可当前验收条件的版本化用例，未改动的条目保留原编号', () => {
  const s = fixture('requirement')
  const changed = revise(s, req, 1, s.docs[0].id, 'AC1', result)
  const evidence = { ...result, results: ['通过', '通过'], reports: ['api · 通过 TestAC1, TestAC2'] }
  const old = publish(changed, req, 4, 'report', evidence)
  expect(old.markdown).toContain('| AC1 | 按日对账 | 未实测 |')
  expect(old.markdown).toContain('| AC2 | 第二项 | 通过 · TestAC2 |')
  for (const report of ['api · 通过 TestAC1V2', 'NODE_TEST_PASSED · Node 行为测试通过 · AC1V2']) {
    const fresh = publish(changed, req, 4, 'report', { ...evidence, reports: [report] })
    expect(fresh.markdown).toContain('| AC1 | 按日对账 | 通过 · ')
  }
})

it('报告 AC 修订后必须重新实测，确认需求不能代替验收', () => {
  const s = fixture('report')
  s.stages.push({ title: '测试', slot: 'tester', actorId: 4 }, { title: '验收', slot: 'review', actorId: 3 })
  s.stageIndex = 3
  s.gate!.kind = 'acceptance'
  expect(() => reply(s, 3, '确认需求', undefined, false, [], req)).toThrow()
  const changed = revise(s, req, 1, s.docs[0].id, 'AC1', result)
  expect(() => reply(changed, 3, '验收通过', 'accept', false, [], req)).toThrow('重新测试')
  expect(reply(changed, 3, '重测', 'retest', false, [], req).stageIndex).toBe(2)
})

it('AC 实测证据按编号绑定，空项不移位，未实测与跳过项不作通过', () => {
  const s = fixture('requirement')
  const out = parseOutcome(JSON.stringify({ summary: '全部通过', results: ['', '通过'], evidence: ['后台通过'],
    reports: ['ok 1 - AC2 移动端截图'], unverifiedItems: [] }))
  expect(out.reports).toBeUndefined()
  expect(out.results).toEqual(['', '通过'])
  const report = publish(s, req, 4, 'report', out)
  expect(report.markdown).not.toContain('本轮无跳过项')
  expect(report.summary).not.toContain('全部通过')
  expect(report.markdown).toContain('AC2 未实测')
  for (const name of ['ok 1 - AC2 示例 # SKIP', 'api · 通过 TestAC20', 'api · 通过 TestOther']) {
    const skipped = publish(s, req, 4, 'report', { ...out, reports: [name] })
    expect(skipped.markdown).toContain('| AC2 | 第二项 | 未实测 |')
  }
  const tested = publish(s, req, 4, 'report', { ...out, reports: ['ok 1 - [AC2] 第二项'], unverifiedItems: [] })
  expect(tested.markdown).toContain('| AC1 | 原条件 | 未实测 |')
  expect(tested.markdown).toContain('| AC2 | 第二项 | 通过 · [AC2] 第二项 |')
  const local = publish(s, req, 4, 'report', { ...out, results: ['通过', '通过'],
    reports: ['隔离 node --test\napi · ok 1 - AC1 支付\nweb · ok 1 - AC2 对账 # TODO'] })
  expect(local.markdown).toContain('| AC1 | 原条件 | 通过 · AC1 支付 |')
  expect(local.markdown).toContain('| AC2 | 第二项 | 未实测 |')
  const missing = publish(s, req, 4, 'report', { ...out, reports: ['api · 通过 TestAC1, TestAC2'],
    results: ['通过', '未实测'], unverifiedItems: [] })
  expect(missing.markdown).toContain('AC2 未实测')
})
