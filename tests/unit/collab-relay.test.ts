import { expect, it } from 'vitest'
import { conclude, pause, reply } from '@/lib/collab/relay'
import { revise } from '@/lib/collab/revision'
import { codingInputs } from '@/lib/collab/coding-inputs'
import { latest, mysqlChecks, parseOutcome, publish } from '@/lib/collab/documents'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import type { TeamActor } from '@/lib/cloud/types'
import { getSupportedReasoningEfforts } from '@/lib/cloud/bot-model-options'
import { BOT_ENGINE_MODELS } from '@/lib/cloud/bot-templates'
import { makeDelivery } from './cloud-workflow-migration-fixtures'

const req = { title: '门店对账', background: '涉及 MySQL 查询', scope: '订单', acceptance: '无重复账单' } as Requirement
const stages = ['clarifier', 'spec_reviewer', 'freeze', 'sre', 'coder', 'tester', 'review']
  .map((slot, i) => ({ title: ['需求主持', '需求评审', '确认需求', '稳定性顾问', '研发工程师', '测试工程师', '人工验收'][i],
    slot, actorId: ['freeze', 'review'].includes(slot) ? 8 : i + 1 }))
const actors: TeamActor[] = stages.map(st => ({ id: st.actorId, teamId: 1, displayName: st.title,
  enabled: true, kind: st.actorId === 8 ? 'human' : 'bot' }))
function session(): CollabSession {
  return { id: 's', name: '试跑', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, stages, stageIndex: 0,
    status: 'running', docs: [], messages: [], assets: [], comments: [], revision: 0, updatedAt: '' }
}
const outcome = { summary: '已整理', unverifiedItems: ['未验证移动端'] }

it.each([true, false])('需求页升版撤销旧版放行并重走评审和确认，原评审结果 %s', passed => {
  const requirement = { ...req, id: 1 }
  let s = conclude(session(), requirement, outcome, 8)
  s = conclude(s, requirement, { ...outcome, passed }, 8)
  if (!passed) s = reply(s, 8, '已核对', 'override', true, actors)
  s = pause(s, 8, 8, 'question', '确认需求')
  expect(s.messages.at(-2)?.reviewedDocId).toBe(s.docs[0].id)
  s = revise(s, requirement, 1, s.docs[0].id, 'AC1', { ...outcome, replacement: '每日对账' })
  expect(s).toMatchObject({ status: 'running', stageIndex: 1 })
  expect(() => reply(s, 8, '确认需求', 'accept', false, actors)).toThrow()
  s = conclude(s, requirement, { ...outcome, passed: true }, 8)
  expect(s.messages.at(-1)?.reviewedDocId).toBe(s.docs[1].id)
  expect(s.stageIndex).toBe(2)
  s = pause(s, 8, 8, 'question', '确认需求')
  expect(reply(s, 8, '确认需求', 'accept', false, actors).stageIndex).toBe(3)
})

it('研发返工有方案变更才发布新版本，保留未修改部分', () => {
  const s = { ...session(), stageIndex: 4 }
  const plan = publish(s, req, 4, 'plan', { ...outcome, modules: '订单模块', validation: '回归测试' })
  s.docs.push(plan)
  const result = { ...outcome, modules: '账单模块' }
  expect(conclude(s, req, result, 8).docs).toHaveLength(1)
  const returned = reply(pause({ ...s, stageIndex: 6 }, 8, 8, 'acceptance', '验收'), 8, '@研发工程师 返工', undefined, false, actors)
  expect(conclude(returned, req, outcome, 8).docs).toHaveLength(1)
  expect(conclude(returned, req, { ...outcome, modules: '订单模块' }, 8).docs).toHaveLength(1)
  const updated = conclude(returned, req, result, 8)
  expect(updated.docs[1].markdown).toBe(plan.markdown.replace('订单模块', '账单模块'))
  expect(updated.messages.at(-1)?.docId).toBe(updated.docs[1].id)
  expect(codingInputs(updated, 4, req)).toEqual(codingInputs(returned, 4, req))
  const second = reply(pause({ ...updated, stageIndex: 6 }, 8, 8, 'acceptance', '验收'), 8, '@研发工程师 返工', undefined, false, actors)
  expect(codingInputs(second, 4, req).context.plan).toBe(updated.docs[1].markdown)
})

it('routes a five-role relay through red-team review, human confirmation and final acceptance', () => {
  let s = session()
  s = conclude(s, req, outcome, 8)
  s = conclude(s, req, { ...outcome, question: '需要限额吗？' }, 8)
  expect(s.gate?.kind).toBe('redteam')
  expect(() => reply(s, 9, '放行', 'override', false, actors)).toThrow()
  expect(() => reply(s, 8, '', 'override', true, actors)).toThrow()
  expect(() => reply(s, 8, '@研发工程师 开始编码', undefined, true, actors)).toThrow()
  expect(reply(s, 8, '已确认边界', 'override', true, actors).override?.gateId).toBe(s.gate!.id)
  s = reply(s, 8, '按日限额', undefined, false, actors)
  expect(s.stageIndex).toBe(0)
  const before = s.docs[0].markdown
  s = conclude(s, req, { ...outcome, corrections: [{ id: 'R1', text: '按日限额' }] }, 8)
  expect(s.docs[0].markdown).toBe(before)
  expect(latest(s, 'requirement')!.markdown).toContain('已被 R2 修正')
  s = conclude(s, req, { ...outcome, passed: true }, 8)
  s = pause(s, 8, 8, 'question', '确认需求')
  expect(() => reply(s, 9, '确认需求', 'accept', false, actors)).toThrow()
  s = reply(s, 8, '确认需求', 'accept', false, actors)
  for (const role of ['sre', 'coder', 'tester']) {
    expect(s.stages[s.stageIndex].slot).toBe(role)
    s = conclude(s, req, { ...outcome, unverifiedItems: [...outcome.unverifiedItems] }, 8)
  }
  for (const rule of mysqlChecks) expect(latest(s, 'plan')!.markdown).toContain(rule)
  expect(latest(s, 'report')!.markdown).toContain('AC1 未实测')
  expect(new Set(s.messages.filter(m => m.type === 'summary').map(m => m.actorId))).toEqual(new Set([1, 2, 4, 5, 6]))
  s = pause(s, 8, 8, 'acceptance', '验收')
  expect(reply(s, 8, '确认', 'accept', false, actors).status).toBe('completed')
})

it('rejects raw text and requires explicit unverified items, including for long responses', () => {
  expect(() => parseOutcome('{"summary":"ok"}')).toThrow()
  const raw = JSON.stringify({ summary: 'ok', modules: 'a'.repeat(60000), unverifiedItems: [] })
  expect(parseOutcome(raw).modules).toHaveLength(60000)
  expect(parseOutcome(raw).unverifiedItems).toContain('未提供实测证据')
  const report = publish(session(), req, 6, 'report', parseOutcome(raw))
  expect(report.markdown).toContain('未核对项')
  expect(report.markdown).not.toContain('本轮无跳过项')
})

it('offers the full Pi reasoning range and provider/model IDs', () => {
  expect(getSupportedReasoningEfforts('pi')).toEqual(['default', 'off', 'low', 'medium', 'high', 'xhigh'])
  expect(BOT_ENGINE_MODELS.pi.every(m => m.value.includes('/'))).toBe(true)
})

it('双仓交付先由产品确认共享字段，再核对两仓实际类型后交给测试', () => {
  const multi = { ...req, productActorId: 8, projects: [makeDelivery(10, 1, 'API'), makeDelivery(11, 2, 'Web')] }
  let s = { ...session(), stages: [{ title: '共享契约', slot: 'contract', actorId: 2 }, stages[4], stages[5]] }
  const approve = (text: string, me = 8) => reply(s, me, text, 'contract', false, actors, multi, true)
  s = conclude(s, multi, { ...outcome, contracts: 'total:number' }, 9, true)
  expect(s.gate).toMatchObject({ ownerActorId: 8, contract: 'shared' })
  expect(() => approve('total:number', 9)).toThrow('指定责任人')
  expect(() => approve('total:number\ntotal:string')).toThrow('重名')
  s = approve('total:number')
  expect(s.stages[s.stageIndex].slot).toBe('coder')
  s = conclude(s, multi, { ...outcome }, 9, true)
  expect(s.gate).toMatchObject({ ownerActorId: 8, contract: 'delivery' })
  expect(() => approve('[1]\ntotal:number')).toThrow('逐一填写')
  expect(() => approve('[1]\ntotal:number\n[2]\ntotal:string')).toThrow('类型不一致')
  s = approve('[1]\ntotal:number\n[2]\ntotal:number')
  expect(s.stages[s.stageIndex].slot).toBe('tester')
  expect(s.messages.filter(m => m.type === 'human').map(m => m.contractApproval)).toEqual(['shared', 'delivery'])
})
