import { expect, it } from 'vitest'
import { acceptanceTags, latest, needsRetest, publish, sourceChanged } from '@/lib/collab/documents'
import { conclude, pause, reply } from '@/lib/collab/relay'
import { revise } from '@/lib/collab/revision'
import { VerificationBlock } from '@/lib/collab/verification-block'
import { verificationReply, blockVerification } from '@/lib/collab/verification-gate'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import type { TeamActor } from '@/lib/cloud/types'

const req = { id: 1, revision: 1, title: '订单', acceptance: '下单', projects: [{}] } as Requirement
const changed = { ...req, revision: 2, acceptance: '下单\n退款' }
const stages = ['clarifier', 'spec_reviewer', 'freeze', 'architect', 'coder', 'custom', 'tester', 'review']
  .map((slot, i) => ({ title: slot, slot, actorId: [1, 2, 3, 1, 4, 5, 6, 3][i] }))
const result = { summary: '已检查', unverifiedItems: [] }
function fixture() {
  const s: CollabSession = { id: 's', requirementId: 1, workflowId: 1, requirementKey: 'RM-1', name: '会话',
    status: 'running', stages, stageIndex: 6, messages: [], docs: [], comments: [], assets: [], updatedAt: '', revision: 1 }
  s.docs.push(publish(s, req, 1, 'requirement', result))
  s.docs.push(publish(s, req, 1, 'plan', { ...result, scope: '下单' }))
  return s
}

it('验收中追加标准，重测回到主持，旧结论不能挂到新修订号上', () => {
  const s = fixture()
  s.docs.push(publish(s, req, 6, 'report', { ...result, results: ['通过'], reports: ['api · 通过 TestAC1'] }))
  const waiting = pause({ ...s, stageIndex: 7 }, 3, 3, 'acceptance', '请验收')
  expect(needsRetest(waiting, changed)).toBe(true)
  expect(() => publish(waiting, changed, 6, 'report', result)).toThrow('重新澄清')
  expect(() => reply(waiting, 3, '验收通过', 'accept', false, [], changed)).toThrow('重新澄清')
  expect(() => reply(waiting, 4, '重测', 'retest', false, [], changed)).toThrow('责任人')
  const returned = reply(waiting, 3, '重测', 'retest', false, [], changed)
  expect(returned.stageIndex).toBe(0)
  expect(returned.messages.at(-1)?.returnTo).toBe(0)
  const updated = conclude(returned, changed, { ...result, acceptance: ['下单'] }, 3)
  expect(updated.stageIndex).toBe(1)
  expect(latest(updated, 'requirement')?.acceptance).toEqual(['下单', '退款'])
  expect(acceptanceTags(updated, changed)).toEqual(['AC1', 'AC2V2'])
  const reviewed = conclude(updated, changed, { ...result, passed: true }, 3)
  expect(reviewed.stageIndex).toBe(2)
  expect(reviewed.messages.at(-1)?.reviewedDocId).toBe(latest(updated, 'requirement')?.id)
  const report = publish(reviewed, changed, 6, 'report', { ...result, results: ['通过'], reports: ['api · 通过 TestAC1'] })
  expect(report.markdown).toContain('| AC2 | 退款 | 未实测 |')
  expect(report.requirementRevision).toBe(2)
})

it('主持提炼或局部批注与原文可不同，原文替换后不会恢复已删除的旧条件', () => {
  const s = fixture()
  s.stages = stages.filter(st => st.slot !== 'spec_reviewer')
  s.stageIndex = 5
  const edited = revise(s, req, 1, s.docs[0].id, 'AC1', { ...result, replacement: '成功下单' })
  expect(sourceChanged(edited, { ...req, revision: 2 })).toBe(false)
  const replaced = { ...changed, acceptance: '查账' }
  expect(sourceChanged(edited, replaced)).toBe(true)
  expect(publish(edited, replaced, 1, 'requirement', { ...result, acceptance: ['成功下单'] }).acceptance).toEqual(['查账'])
  const legacy = structuredClone(s)
  delete legacy.docs[0].sourceAcceptanceHash
  expect(sourceChanged(legacy, changed)).toBe(true)
  expect(reply({ ...legacy, status: 'failed' }, 3, '', 'retry', false, [], changed).stageIndex).toBe(0)
})

it.each(['failed', 'manual'] as const)('验证门 %s 重新执行时按变化的依据决定是否需要新交付', status => {
  const blocked = blockVerification(fixture(), req, new VerificationBlock(status, '未完成'), 3)
  const retry = (s: CollabSession, r: Requirement) => verificationReply(s, r, 3, '重试', 'retry')
  expect(retry(blocked, req).stageIndex).toBe(6)
  expect(retry(blocked, changed).stageIndex).toBe(0)
  expect(retry(blocked, { ...req, revision: 2 }).stageIndex).toBe(4)
  const amended = revise(blocked, req, 1, blocked.docs[1].id, '3', { ...result, replacement: '下单与退款' })
  const returned = retry(amended, req)
  expect(returned.stageIndex).toBe(4)
  expect(returned.messages.at(-1)).toMatchObject({ returnTo: 4, stageIndex: 6 })
  expect(conclude(returned, req, result, 3).stageIndex).toBe(5)
  expect(retry(amended, { ...req, projects: [] }).stageIndex).toBe(6)
})

it('同一规划师兼任主持和架构师，点名优先返回最近可达阶段', () => {
  const actors = [{ id: 1, kind: 'bot', enabled: true, displayName: '规划师' },
    { id: 6, kind: 'bot', enabled: true, displayName: '测试' }] as TeamActor[]
  const s = pause({ ...fixture(), stageIndex: 7 }, 3, 3, 'acceptance', '请验收')
  const route = (index: number, name: string) =>
    reply({ ...s, stageIndex: index }, 3, '@' + name + ' 修改实施方案', undefined, false, actors, req)
  expect(route(7, '规划师').stageIndex).toBe(3)
  expect(route(2, '规划师').stageIndex).toBe(0)
  expect(() => route(2, '测试')).toThrow('前置门禁')
})
