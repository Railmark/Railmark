import { draftBatch, runBatch } from '@/lib/orchestration/batch'
import { readCheckpoint, writeCheckpoint } from '@/lib/orchestration/checkpoint'
import { describe, expect, it } from 'vitest'
import { normalizeBotConfig } from '@/lib/cloud/bot-skills-catalog'
import { buildStarterBots, buildStarterWorkflow } from '@/lib/cloud/workflow-templates'
import type { TeamActor } from '@/lib/cloud/types'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, requestFor, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const human: TeamActor = { id: 1, teamId: 1, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u' }
let seq = 1
const bots = buildStarterBots(1, () => ++seq)
const flow = buildStarterWorkflow(1, bots, 5)
const ctx: Context = {
  teamId: 1, actors: [human, ...bots], squads: [], workflows: [flow],
  requirement: { id: 9, squadId: 0, workflowId: 0 },
}
const snapshot = JSON.stringify({ title: '退押金', acceptance: '线下支付\n商管登记', children: [{ id: 8, acceptance: '到账' }] })
const signed: Handoff = {
  requirementId: 9, revision: 2, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '结论', createdAt: '', reason: '', local: true,
}
const env: Environment = { snapshot, actors: ctx.actors, history: [signed], cloud: false }
const pass = { kind: 'pass', text: '核对完成' } as const
const freeze = { kind: 'freeze' } as const

describe('编排配置', () => {
  it('保存预设角色，兼容旧配置', () => {
    expect(normalizeBotConfig({ slotKey: 'sre' })).toEqual({ slotKey: 'sre' })
    expect(normalizeBotConfig({ slotKey: 'unknown' })).toBeUndefined()
  })
  it('需求覆盖业务，移除可选专家后主线仍可运行', () => {
    const policy = { workflow: 'full', experts: ['contract'], bindings: { coder: 3 } } as const
    const business = { ...policy, experts: [...policy.experts] }
    const first = resolvePlan(ctx, business)
    expect(first.steps.find(s => s.slot === 'coder')?.actorId).toBe(3)
    expect(first.steps.map(s => s.slot)).toContain('contract')
    const second = resolvePlan(ctx, business, { workflow: 'light', experts: [], bindings: { coder: 1 } })
    expect(second.steps.map(s => s.slot)).toEqual(['clarifier', 'freeze', 'coder', 'tester', 'review'])
    expect(second.steps[2].actorId).toBe(1)
    expect(first.steps.find(s => s.slot === 'coder')?.actorId).toBe(3)
  })
  it('保留旧画布的退回路径，拒绝多主线和悬空节点', () => {
    expect(resolvePlan(ctx).steps.find(s => s.slot === 'tester')?.rejectTo).toBe('node-coder')
    for (const edges of [flow.edges.slice(1), [...flow.edges, { id: 'extra', source: 'node-trigger', target: 'node-review' }]]) {
      expect(() => resolvePlan({ ...ctx, workflows: [{ ...flow, edges }] })).toThrow()
    }
  })
  it('删除画布退回连线后不按岗位补回，模板保留显式路径', () => {
    const workflows = [{ ...flow, edges: flow.edges.filter(e => e.id !== 'e-v-c') }]
    const plan = resolvePlan({ ...ctx, workflows })
    expect(plan.steps.some(s => s.rejectTo)).toBe(false)
    expect(resolvePlan(ctx, { workflow: 'signed' }).steps.at(-1)?.rejectTo).toBe('coder')
  })
  it('禁止失效成员、越界分工、研发自验和 Bot 签字', () => {
    const invalid: Record<string, number>[] = [{ review: 2 }, { coder: 3, tester: 3 }, { coder: 40 }]
    for (const bindings of invalid) {
      expect(() => resolvePlan(ctx, { workflow: 'full', bindings })).toThrow()
    }
    expect(() => resolvePlan(ctx, { actorIds: [1] })).toThrow()
    expect(() => resolvePlan(ctx, { workflow: 42 })).toThrow()
  })
})

describe('人工关卡与逐条验收', () => {
  it('只有当前版本有效的人工确认能继续，确认变更会阻止后续调用', () => {
    const run = start(resolvePlan(ctx, { workflow: 'signed' }), snapshot)
    for (const history of [[], [{ ...signed, snapshot: '旧版' }], [{ ...signed, actorId: 2, productActorId: 2 }]]) {
      expect(() => advance(run, { ...env, history }, freeze)).toThrow()
    }
    expect(() => advance(run, env, pass)).toThrow()
    const accepted = advance(run, env, freeze)
    expect(() => requestFor(accepted, { ...env, history: [{ ...signed, revision: 3 }] })).toThrow()
    expect(() => advance(accepted, { ...env, snapshot: '新版' }, pass)).toThrow()
  })
  it('替换执行者仍保留岗位职责，同时加载该 Bot 的执行方法', () => {
    const actors = ctx.actors.map(a => a.id === 2 ? { ...a, botPrompt: '引用需求原句' } : a)
    const plan = resolvePlan({ ...ctx, actors }, { workflow: 'full', bindings: { clarifier: 2 } })
    const req = requestFor(start(plan, snapshot), { ...env, actors })
    expect(req.prompt).toContain('逐条映射原始诉求')
    expect(req.prompt).toContain('引用需求原句')
    expect(req.provider).toBe('claude')
    expect(() => resolvePlan(ctx, { workflow: 'full', bindings: { clarifier: 2, spec_reviewer: 2 } })).toThrow()
  })
  it('临时专家只能向当前节点提供建议，禁止重复咨询和递归传递', () => {
    const first = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    const run = advance(first, env, { kind: 'draft', expert: 'sre', text: '建议监控回滚率' })
    expect(run.cursor).toBe(0)
    expect(requestFor(run, env).prompt).toContain('建议监控回滚率')
    expect(requestFor(run, env, 'contract').prompt).not.toContain('建议监控回滚率')
    expect(() => requestFor(run, env, 'sre')).toThrow()
    const final = advance(run, env, { kind: 'draft', expert: 'contract', text: '检查分页' })
    expect(() => requestFor(final, env, 'sql_review')).toThrow()
    expect(requestFor(advance(final, env, pass), env).prompt).not.toContain('建议监控回滚率')
  })
  it('记录六个岗位的模拟调用，建议不推进，退回保留旧记录，逐条验收后人工结束', () => {
    let run = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    for (const slot of ['clarifier', 'spec_reviewer', 'freeze', 'architect', 'sre', 'coder', 'tester']) {
      expect(run.plan.steps[run.cursor].slot).toBe(slot)
      if (slot === 'freeze') {
        run = advance(run, env, freeze)
        continue
      }
      expect(requestFor(run, env).prompt).toContain('商管登记')
      run = advance(run, env, { kind: 'draft', text: slot + ' 模拟建议', findings: slot === 'tester'
        ? ['AC1', 'AC2', '8-AC1'].map(id => ({ id, verdict: 'unverified', reason: '待核对' })) : [] })
      expect(run.plan.steps[run.cursor].slot).toBe(slot)
      if (slot !== 'tester') run = advance(run, env, pass)
    }
    expect(run.log.filter(e => e.kind === 'draft')).toHaveLength(6)
    run = advance(run, env, { kind: 'reject', text: '漏了商管登记' })
    expect(requestFor(run, env).prompt).toContain('漏了商管登记')
    expect(() => advance(run, env, pass)).toThrow('交付凭据')
    run = advance(run, env, { ...pass, text: '补充商管登记 commit2' })
    expect(run.log.at(-1)?.round).toBe(2)
    expect(() => advance(run, env, { ...pass, evidence: { AC1: 'ok', AC2: 'ok' } })).toThrow()
    run = advance(run, env, { ...pass, evidence: { AC1: '支付凭证', AC2: '登记流水', '8-AC1': '回执' } })
    expect(() => requestFor(run, env)).toThrow()
    expect(() => advance(run, { ...env, cloud: true, userId: 'other' }, pass)).toThrow()
    run = advance(run, env, pass)
    expect(run.cursor).toBe(run.plan.steps.length)
    expect(() => advance(run, env, pass)).toThrow()
  })
})

describe('研发交付和独立验证', () => {
  const product = {
    target: { directoryId: 4, branch: 'feature', projectName: 'refund', group: 'backend' },
    result: { artifact: 'run1', digest: 'hash1', directory: '/copy', branch: 'feature', baseCommit: 'base',
      summary: '完成', changes: [{ path: 'refund.go', status: 'M' }], moreChanges: false },
  }
  const check = { artifact: 'run1', base: 'base', digest: 'hash1', status: 'passed', report: 'TestRetry', diff: 'refund.go +3' }
  const edit = { kind: 'edit', product, text: '修改退款' } as const
  const accept = { ...pass, evidence: { AC1: 'log1', AC2: 'log2', '8-AC1': 'log3' } }
  const coder = advance(advance(start(resolvePlan(ctx), snapshot), env, freeze), env, pass)
  const tester = advance(advance(coder, env, edit), env, pass)

  it('过期凭据、失败测试、遗漏验证都不能通过', () => {
    expect(() => advance(tester, env, accept)).toThrow('尚未核验')
    expect(() => advance(tester, env, { kind: 'verify', text: 'x', check: { ...check, digest: 'other' } })).toThrow()
    const failed = advance(tester, env, { kind: 'verify', text: 'x', check: { ...check, status: 'failed' } })
    expect(() => advance(failed, env, accept)).toThrow('验证失败')
    expect(() => advance(failed, env, { kind: 'verify', text: 'x', check: { ...check, status: 'manual' } })).toThrow()
    const repair = advance(failed, env, { kind: 'reject', text: '修改' })
    const unchanged = advance(repair, env, { ...edit, product: { ...product, result: { ...product.result, artifact: 'copy' } } })
    expect(() => advance(unchanged, env, pass)).toThrow('修复')
    const next = advance(repair, env, { ...edit, product: { ...product, result: { ...product.result, artifact: 'run2', digest: 'hash2' } } })
    expect(() => advance(advance(next, env, pass), env, accept)).toThrow('尚未核验')
  })

  it('已通过的副本退回后需实际改动、重新验证，重复验真不能清除反例', () => {
    const verify = { kind: 'verify', check, text: check.report } as const
    const checked = advance(tester, env, verify)
    const findings = ['AC1', 'AC2', '8-AC1'].map(id =>
      ({ id, verdict: id === 'AC1' ? 'failed' : 'supported', reason: '边界反例' }))
    const reviewed = advance(checked, env, { kind: 'draft', text: '反例', findings })
    const again = advance(reviewed, env, verify)
    expect(() => advance(again, env, accept)).toThrow('裁定')
    const later = advance(again, env, { kind: 'draft', text: '通过', findings: findings.map(f => ({ ...f, verdict: 'supported' })) })
    expect(() => advance(later, env, accept)).toThrow('裁定')
    const repair = advance(again, env, { kind: 'reject', text: '修复边界' })
    expect(() => advance(repair, env, pass)).toThrow('修复')
    const result = { ...product.result, artifact: 'run2', digest: 'hash2' }
    const next = advance(advance(repair, env, { ...edit, product: { ...product, result } }), env, pass)
    expect(() => advance(next, env, verify)).toThrow()
    expect(() => advance(next, env, accept)).toThrow('尚未核验')
    const fixed = advance(next, env, { ...verify, check: { ...check, artifact: 'run2', digest: 'hash2' } })
    expect(advance(fixed, env, accept).cursor).toBe(next.cursor + 1)
  })

  it('实测通过仍需处理未覆盖条款，咨询不能替代验收', () => {
    const run = advance(tester, env, { kind: 'verify', check, text: check.report })
    const req = JSON.parse(requestFor(run, env).prompt)
    expect(req.intent).toBe('verify_clauses')
    expect(req.deliveries[0].verification).toEqual(check)
    expect(requestFor(run, env, 'sre').prompt).not.toContain('refund.go +3')
    const findings = ['AC1', 'AC2', '8-AC1'].map(id =>
      ({ id, verdict: id === 'AC2' ? 'unverified' : 'supported', reason: '检查结果' }))
    expect(() => advance(run, env, { kind: 'draft', text: 'x', findings: findings.slice(1) })).toThrow()
    const reviewed = advance(run, env, { kind: 'draft', text: 'x', findings })
    expect(() => advance(reviewed, env, accept)).toThrow('裁定')
    const done = advance(reviewed, env, { ...accept, resolutions: { AC2: '补测流水已核对' } })
    expect(done.log.at(-1)?.resolutions).toEqual({ AC2: '补测流水已核对' })
  })

  it('云端、未签署和非研发节点不能绑定本机副本', () => {
    expect(() => advance(coder, { ...env, cloud: true, userId: 'u' }, edit)).toThrow()
    expect(() => advance({ ...coder, revision: undefined }, env, edit)).toThrow()
    expect(() => advance(tester, env, edit)).toThrow()
  })
})

describe('只读批处理与恢复', () => {
  const initial = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
  it('主持和评审逐步落盘，停在人工确认，签署后停在改码前', async () => {
    let run = initial
    const calls: string[] = []
    const call = async (_provider: string, _model: string, prompt: string) => {
      calls.push(prompt)
      return { output: '建议' + calls.length, findings: [] }
    }
    await runBatch(run, () => env, call, next => { run = next }, () => false)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('建议1')
    expect(run.plan.steps[run.cursor].slot).toBe('freeze')
    expect(run.log.map(e => e.kind)).toEqual(['proposal', 'proposal'])
    const signed = advance(run, env, freeze)
    await runBatch(signed, () => env, call, next => { run = next }, () => false)
    expect(run.plan.steps[run.cursor].slot).toBe('coder')
    expect(() => advance(run, env, { kind: 'proposal', text: 'x' })).toThrow()
    expect(draftBatch(run, env.actors)).toEqual([])
  })
  it('中断和失败均保留已完成工作，手动 Bot 不自动运行', async () => {
    let run = initial
    let stop = false
    await runBatch(run, () => env, async () => ({ output: 'x', findings: [] }), next => {
      run = next
      stop = true
    }, () => stop)
    expect(run.cursor).toBe(1)
    await expect(runBatch(run, () => env, async () => { throw Error('超时') },
      next => { run = next }, () => false)).rejects.toThrow('超时')
    expect(run.cursor).toBe(1)
    expect(run.log.at(-1)?.kind).toBe('error')
    const manual = start(resolvePlan(ctx, { workflow: 'full', bindings: { clarifier: 2 } }), snapshot)
    expect(draftBatch(manual, env.actors)).toEqual([])
  })
  it('草稿恢复后保留实测证据，拒绝过期写入和损坏数据', () => {
    let raw: string | null = null
    const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value } }
    const before = readCheckpoint(storage, 'req')
    const saved = { ...before, run: initial, pending: { text: 'demo', evidence: { AC1: 'report' }, resolutions: {} } }
    writeCheckpoint(storage, 'req', before, saved)
    expect(readCheckpoint(storage, 'req')).toEqual(saved)
    expect(() => writeCheckpoint(storage, 'req', before, before)).toThrow()
    raw = '{}'
    expect(() => readCheckpoint(storage, 'req')).toThrow()
  })
})
