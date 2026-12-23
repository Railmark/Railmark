import { describe, expect, it, vi } from 'vitest'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, requestFor, start, type Environment } from '@/lib/orchestration/run'
import { canEditWorkflow } from '@/lib/orchestration/providers'
import { draftBatch, parallelDrafts, runBatch, waveSize } from '@/lib/orchestration/batch'
import { transfer } from '@/lib/orchestration/transfer'
import { deliveryId, assignedRun } from '@/lib/orchestration/delivery'
import { assess } from '@/lib/orchestration/risk'
import { openJournal } from '@/lib/orchestration/journal'
import { enqueue } from '@/lib/orchestration/queue'
import type { TeamActor, WorkflowNode } from '@/lib/cloud/types'
import type { Handoff } from '@/lib/planning/types'
import type { Delivery } from '@/lib/mygo'

const actors: TeamActor[] = [
  { id: 1, teamId: 1, kind: 'human', displayName: '陈', enabled: true, role: 'owner' },
  { id: 2, teamId: 1, kind: 'human', displayName: '李', enabled: true, jobs: ['Java'] },
  { id: 3, teamId: 1, kind: 'bot', displayName: '稳定性', enabled: true, botConfig: { slotKey: 'sre' }, triggerMode: 'auto' },
  { id: 4, teamId: 1, kind: 'bot', displayName: '数据', enabled: true, botConfig: { slotKey: 'sql_review' }, triggerMode: 'auto' },
  { id: 5, teamId: 1, kind: 'bot', displayName: '研发', enabled: true, botConfig: { slotKey: 'coder' } },
  { id: 6, teamId: 1, kind: 'bot', displayName: '测试', enabled: true, botConfig: { slotKey: 'tester' } },
]
const ctx: Context = { teamId: 1, actors, squads: [], workflows: [], requirement: { id: 10, squadId: 0, workflowId: 0, title: '退款' } }
const snapshot = JSON.stringify({ title: '退款', acceptance: '去重', children: [] })
const history: Handoff[] = [{
  engineerId: 2, reason: '', createdAt: '', local: true, requirementId: 10, snapshot, status: 'confirmed', action: 'confirm', actorId: 1, productActorId: 1,
  actorName: '陈', summary: '确认', revision: 1, questions: []
}]
const env: Environment = { snapshot, actors, history, cloud: false }
const pass = (text: string) => ({ kind: 'pass' as const, text })
const freeze = { kind: 'freeze' } as const

describe('工作流依赖', () => {
  it('只传声明的输入，退回修订替换旧产物', () => {
    let r = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    r = advance(r, env, pass('作废草案'))
    r = advance(r, env, { kind: 'reject', text: '重写' })
    expect(JSON.parse(requestFor(r, env).prompt).feedback).toBe('重写')
    r = advance(r, env, pass('新版'))
    const request = requestFor(r, env).prompt
    expect(request).not.toContain('作废草案')
    expect(JSON.parse(request).inputs[0]).toMatchObject({ kind: 'questions', producer: 'clarifier', round: 2 })
    r = advance(advance(r, env, pass('评审建议')), env, freeze)
    expect(requestFor(r, env).prompt).not.toContain('评审建议')
    expect(JSON.parse(requestFor(r, env).prompt).inputs[0].items[0].text).toContain('已确认')
  })
  it('按风险裁剪画布，独立分支汇合，禁止向未来节点取值', () => {
    const nodes: WorkflowNode[] = [0, 3, 4, 5, 6].map(id => ({
      id: String(id), position: { x: id, y: 0 }, data: {
        title: String(id), kind: id ? 'bot' : 'trigger', botActorId: id, condition: id === 4 ? 'critical' : undefined
      }
    }))
    const edges = ['03', '04', '35', '45', '56'].map(id => ({ id, source: id[0], target: id[1] }))
    const graph = { ...ctx, workflows: [{ id: 7, teamId: 1, name: '跨仓', description: '', enabled: true, isDefault: true, nodes, edges }] }
    const plan = resolvePlan(graph)
    expect(plan.steps.find(s => s.id === '5')?.inputs).toEqual(['3', '4'])
    const r = advance(start(plan, snapshot), env, freeze)
    expect(waveSize(r)).toBe(2)
    expect(() => requestFor({ ...r, cursor: 3 }, env)).toThrow('缺少')
    const light = resolvePlan({ ...graph, requirement: { ...ctx.requirement, title: '修改文案' } })
    expect(light.skipped).toEqual(['4'])
    expect(light.steps.find(s => s.id === '5')?.inputs).toEqual(['3'])
    nodes[1].data.inputNodeIds = ['6']
    expect(() => resolvePlan(graph)).toThrow('上游')
  })
  it('并发调用时分支互不可见，单个分支失败只重试失败项', async () => {
    let r = start(resolvePlan(ctx, { workflow: 'signed', experts: ['sre', 'sql_review'], parallel: true }), snapshot)
    r = advance(advance(r, env, freeze), env, pass('拆分'))
    let n = 0, peak = 0, failed = false
    const prompts: string[] = []
    const call = async (_: string, __: string, prompt: string) => {
      prompts.push(prompt)
      peak = Math.max(peak, ++n)
      await Promise.resolve()
      n--
      if (prompt.includes('"node":"SQL 评审"') && !failed) { failed = true; throw Error('超时') }
      return { output: '分支意见', findings: [] }
    }
    await expect(parallelDrafts(r, () => env, call, next => { r = next })).rejects.toThrow('超时')
    expect(peak).toBe(2)
    await runBatch(r, () => env, call, next => { r = next }, () => false)
    expect(prompts).toHaveLength(3)
    expect(prompts.join('')).not.toContain('分支意见')
    expect(r.plan.steps[r.cursor].slot).toBe('coder')
    expect(JSON.parse(requestFor(r, env).prompt).inputs).toHaveLength(3)
  })
  it('按能力匹配并要求人工批准，不能转给测试本人', () => {
    const plan = resolvePlan(ctx, { workflow: 'signed', capabilities: { architect: 'Java' }, approvals: { architect: 1 } })
    let r = advance(start(plan, snapshot), env, freeze)
    expect(plan.steps[r.cursor].actorId).toBe(2)
    expect(() => advance(r, env, pass('方案'))).toThrow('审批')
    r = advance(r, env, { ...pass('方案'), approvedBy: 1 })
    expect(() => transfer(r, env, 6, '研发转交')).toThrow('独立')
    r = transfer(r, env, 2, '人工接手')
    expect(r.log.at(-1)?.kind).toBe('transfer')
    expect(() => requestFor(r, env)).toThrow('人工')
  })
  it('受限候选池不能回退到匿名内置 Bot，旧计划也不能绕过', () => {
    expect(() => resolvePlan(ctx, { workflow: 'signed', actorIds: [1, 2], bindings: { architect: 2 } })).toThrow('研发')
    const plan = resolvePlan(ctx, { workflow: 'signed', actorIds: [1, 2, 5, 6], bindings: { architect: 2 } })
    expect(plan.steps.find(s => s.slot === 'coder')?.actorId).toBe(5)
    const legacy = { ...resolvePlan(ctx, { workflow: 'signed' }), pool: [1, 2] }
    const r = advance(start(legacy, snapshot), env, freeze)
    expect(() => requestFor(r, env)).toThrow('候选池')
    const disabled = actors.map(a => a.id === 5 ? { ...a, enabled: false } : a)
    expect(() => resolvePlan({ ...ctx, actors: disabled }, { workflow: 'signed' })).toThrow('研发')
  })
  it('禁止执行人自批、普通成员改派审批和转交后回头审批', () => {
    const policy = { workflow: 'signed' as const, bindings: { architect: 2 }, approvals: { architect: 1 } }
    expect(() => resolvePlan(ctx, { ...policy, approvals: { architect: 2 } })).toThrow('独立')
    const r = advance(start(resolvePlan(ctx, policy), snapshot), env, freeze)
    const cloud = { ...env, cloud: true, userId: '2', actors: actors.map(a => ({ ...a, userId: String(a.id) })) }
    expect(() => transfer(r, cloud, 2, '自己批', true)).toThrow('无权')
    expect(() => transfer(r, env, 2, '自己批', true)).toThrow('独立')
    expect(() => transfer(r, env, 1, '转给审批人')).toThrow('独立')
    const next = transfer(r, env, 3, '交给专家')
    expect(() => transfer(next, env, 2, '原执行人审批', true)).toThrow('独立')
    const old = { ...r, plan: { ...r.plan, steps: r.plan.steps.map(s => s.slot === 'architect' ? { ...s, approverId: 2 } : s) } }
    expect(() => advance(old, cloud, { ...pass('旧配置'), approvedBy: 2 })).toThrow('独立')
  })
  it('架构产物按条款交接，未声明的草稿不外传', () => {
    let r = advance(start(resolvePlan(ctx, { workflow: 'signed' }), snapshot), env, freeze)
    const def = JSON.parse(requestFor(r, env).prompt)
    expect(def.requiredOutputs).toEqual(['AC1'])
    expect(() => advance(r, env, { kind: 'draft', text: '错误', items: [{ id: 'AC2', text: '错误' }] })).toThrow('定义')
    const items = [{ id: 'AC1', text: '增加幂等检查' }]
    r = advance(r, env, { kind: 'draft', text: '建议', items })
    r = advance(r, env, pass('建议'))
    const prompt = JSON.parse(requestFor(r, env).prompt)
    expect(prompt.inputs[0].items).toEqual(items)
  })
  it('多仓必须共享契约，逐仓核对交付，分支变化使旧计划失效', () => {
    const projects = [1, 2].map(directoryId => ({ directoryId, projectName: String(directoryId), branch: 'main', group: 'backend' } as Delivery))
    expect(assess({ ...ctx.requirement, projects }).level).toBe(4)
    const plan = resolvePlan({ ...ctx, requirement: { ...ctx.requirement, projects } }, { workflow: 'signed' })
    let r = advance(start(plan, snapshot), env, freeze)
    r = advance(r, env, pass('拆分'))
    expect(() => advance(r, env, pass('ok'))).toThrow('字段')
    r = advance(r, env, pass('page:number'))
    const [a, b] = projects.map(d => deliveryId(d))
    const split = resolvePlan({ ...ctx, requirement: { ...ctx.requirement, projects } }, { workflow: 'signed', targetActors: { [a]: 2, [b]: 5 } })
    const splitRun = { ...r, plan: split }
    expect(() => requestFor(assignedRun(splitRun, projects[0]), env)).toThrow('人工')
    expect(requestFor(assignedRun(splitRun, projects[1]), env).provider).toBe('codex')
    expect(() => resolvePlan({ ...ctx, requirement: { ...ctx.requirement, projects } }, { workflow: 'signed', targetActors: { [b]: 6 } })).toThrow('独立')
    const action = { ...pass('完成'), contracts: { [a]: 'page:number', [b]: 'pages:number' }, evidence: { [a]: 'commit1', [b]: 'commit2' } }
    expect(() => advance(r, env, action)).toThrow('字段')
    action.contracts[b] = 'page:number'
    expect(() => advance(r, env, { ...action, evidence: {} })).toThrow('凭据')
    expect(() => advance(r, { ...env, projects: [] }, action)).toThrow('目标')
    const next = advance(r, { ...env, projects }, action)
    expect(requestFor(next, env).prompt).toContain('commit2')
  })
})

describe('持久化与任务队列', () => {
  it('队列用同一任务 ID 续租和释放，锁定期间不加载可编辑记录', async () => {
    const storage = { getItem: () => null, setItem() {}, removeItem() {} }
    const key = 'railmark.workflow.v1:desktop:demo:req:1'
    const calls: string[] = []
    let locked = false
    const open = () => openJournal(storage, key, 'demo', async (_, __, rev, body, owner) => {
      if (owner) {
        calls.push(owner)
        if (body) locked = !!JSON.parse(body).job
      }
      return { locked, revision: body ? rev + 1 : 0, body }
    })
    const journal = await open()
    vi.useFakeTimers()
    try {
      await enqueue(key, journal, '起草', () => {}, async () => {
        await expect(open()).rejects.toThrow('其他窗口')
        await vi.advanceTimersByTimeAsync(30000)
      })
      await vi.advanceTimersByTimeAsync(60000)
      expect(calls).toHaveLength(4)
      expect(new Set(calls).size).toBe(1)
      expect(locked).toBe(false)
    } finally { vi.useRealTimers() }
  })
  it('导入旧数据，任务串行，失败保留中间结果，冲突不覆盖', async () => {
    const rows = new Map<string, { body: string, revision: number }>()
    const old = new Map([['key', '{"policy":{"workflow":"signed"}}']])
    const storage = { getItem: (k: string) => old.get(k) ?? null, setItem: (k: string, v: string) => old.set(k, v), removeItem: (k: string) => old.delete(k) }
    const open = (id: string) => openJournal(storage, 'railmark.workflow.v1:desktop:demo:req:' + id, 'demo', async (_, key, rev, body) => {
      const row = rows.get(key) ?? { revision: 0, body: '' }
      if (!body) return row
      if (row.revision !== rev) throw Error('版本冲突')
      rows.set(key, { revision: rev + 1, body })
      return rows.get(key)!
    })
    old.set('railmark.workflow.v1:desktop:demo:req:1', old.get('key')!)
    const a = await open('1'), b = await open('2'), stale = await open('1')
    expect(a.current().policy.workflow).toBe('signed')
    const calls: string[] = []
    const first = enqueue('1', a, '起草', () => { }, async commit => {
      calls.push('A')
      await commit({ pending: { text: '阶段成果', resolutions: {}, evidence: {} } })
      calls.push('B')
      throw Error('中断')
    })
    const second = enqueue('2', b, '复核', () => { }, async () => { calls.push('C') })
    await expect(first).rejects.toThrow('中断')
    await second
    expect(calls).toEqual(['A', 'B', 'C'])
    const recovered = (await open('1')).current()
    expect(recovered.job?.status).toBe('interrupted')
    expect(recovered.pending?.text).toBe('阶段成果')
    await expect(stale.save(stale.current(), { policy: {} })).rejects.toThrow('冲突')
  })
})

describe('RM-30 回归', () => {
  it('英文退款词只在 ASCII 字母数字以外的边界触发资金风险', () => {
    const risk = (title: string) => assess({ ...ctx.requirement, title })
    for (const word of ['refund', 'REFUNDS', 'ReFuNd']) {
      for (const left of ['', ' ', '_', '中文', '-', 'a', '2']) {
        for (const right of ['', ' ', '_', '申请', '-', 'z', '2']) {
          const hit = !/[a-z0-9]/.test(left + right)
          const result = risk(left + word + right)
          expect(result.level).toBe(hit ? 4 : 2)
          expect(result.reasons.includes('资金相关')).toBe(hit)
          expect(result.policy.workflow).toBe(hit ? 'full' : 'light')
        }
      }
    }
    expect(['refundable', 'preRefund', '退款', '文案'].map(s => risk(s).level)).toEqual([2, 2, 4, 1])
  })

  it('Antigravity 可以自动起草和编辑，Grok 只起草', () => {
    expect(canEditWorkflow('antigravity')).toBe(true)
    expect(canEditWorkflow('grok')).toBe(false)
    const r = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    r.plan.steps[0].actorId = 3
    const bots = actors.map(a => ({ ...a, botEngine: 'antigravity' as const }))
    expect(draftBatch(r, bots)[0].provider).toBe('antigravity')
  })

  it('只探测远程版本，区分本地保存、外部修改和租约', async () => {
    let revision = 0, locked = false
    const storage = { getItem: () => null, setItem() {}, removeItem() {} }
    const journal = await openJournal(storage, 'railmark.workflow.v1:desktop:demo:req:1', 'demo', async (_, __, rev, body) => {
      if (body) revision++
      else if (revision) expect(rev).toBe(-1)
      return { revision, body: '', locked }
    })
    void journal.save(journal.current(), { policy: { workflow: 'light' } })
    expect(await journal.changed()).toBe(false)
    revision++
    expect(await journal.changed()).toBe(true)
    locked = true
    await expect(journal.changed()).rejects.toThrow('其他窗口')
    expect(journal.current().policy.workflow).toBe('light')
  })
})
