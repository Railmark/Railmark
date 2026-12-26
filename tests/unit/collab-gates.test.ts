import { expect, it } from 'vitest'
import { mention, reply } from '@/lib/collab/relay'
import { VerificationBlock } from '@/lib/collab/verification-block'
import { blockVerification, verificationReply } from '@/lib/collab/verification-gate'
import { references } from '@/components/workspace/collab/mentions'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import type { TeamActor } from '@/lib/cloud/types'

const req = { id: 1, acceptance: '收款正确', revision: 2, projects: [{}, {}] } as Requirement
const session: CollabSession = {
  id: 'test', revision: 2, name: '收款', workflowId: 2, status: 'running', requirementId: 1,
  requirementKey: 'RM-2', updatedAt: '', stageIndex: 1, docs: [], messages: [], comments: [], assets: [],
  stages: [{ title: '研发', slot: 'coder', actorId: 1 }, { title: '测试', slot: 'tester', actorId: 2 },
    { title: '人工验收', slot: 'review', actorId: 3 }],
}
const blocked = (status: 'manual' | 'failed') =>
  blockVerification(session, req, new VerificationBlock(status, '订单服务'), 4)

it('补证按仓记录，不能替代实测结论或跳过人工验收', () => {
  const s = blocked('manual')
  expect(s.gate).toMatchObject({ ownerActorId: 3, verification: 'manual' })
  expect(s.docs.at(-1)?.markdown).toContain('AC1 未实测')
  const evidence = '[1] API 日志核对\n[2] 网页跑单截图'
  const manual = (text: string, actor = 3, revision = 2) =>
    verificationReply(s, { ...req, revision }, actor, text, 'manualEvidence')
  expect(() => manual(evidence, 4)).toThrow()
  expect(() => manual(evidence, 3, 3)).toThrow()
  for (const bad of ['', '[1] 单仓', '[1] 无\n[1] 重复', '[1] 无\n[2] ']) expect(() => manual(bad)).toThrow()
  const next = manual(evidence)
  expect(next).toMatchObject({ stageIndex: 2, status: 'running' })
  expect(next.messages.at(-1)?.text).toContain(evidence)
  expect(next.docs).toEqual(s.docs)
})

it('明确失败保留缺陷、允许重试或退回、禁止人工放行', () => {
  const s = blocked('failed')
  expect(s.docs[0].markdown).toContain('D1 订单服务')
  expect(s.docs[0].retestRequired).toBe(true)
  expect(() => verificationReply(s, req, 3, '[1] ok\n[2] ok', 'manualEvidence')).toThrow()
  expect(verificationReply(s, req, 3, '重测', 'retry')).toMatchObject({ status: 'running', stageIndex: 1 })
  const returned = verificationReply(s, req, 3, '请修复', 'returnCode')
  expect(returned.stageIndex).toBe(0)
  expect(returned.messages.at(-1)?.returnTo).toBe(0)
})

it('对话引用、点名路由与批注共享标点识别规则', () => {
  const actor = { id: 1, displayName: '研发工程师', enabled: true, kind: 'bot' } as TeamActor
  const refs = [{ actor, token: actor.displayName, label: actor.displayName, detail: '' }]
  for (const suffix of ['！请调整', '？', '；先做接口', '。', '，', ' 请修改', '']) {
    const text = '@研发工程师' + suffix
    expect(references(text, refs)).toContain(refs[0])
    expect(mention(text, [actor])).toBe(actor)
    expect(reply(session, 3, text, undefined, false, [actor], req).stageIndex).toBe(0)
  }
  expect(mention('@研发工程师/api', [actor])).toBeUndefined()
})
