import { describe, expect, it } from 'vitest'
import { buildStarterBots } from '@/lib/cloud/workflow-templates'
import type { TeamActor } from '@/lib/cloud/types'
import type { Delivery } from '@/lib/mygo'
import { parallelDrafts, runBatch } from '@/lib/orchestration/batch'
import { toWireDraftRequest, type DraftRequest } from '@/lib/orchestration/draft'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, requestFor, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const human: TeamActor = { id: 1, teamId: 1, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u' }
let seq = 1
const bots = buildStarterBots(1, () => ++seq)
const projects: Delivery[] = [
  { directoryId: 20, projectName: 'web', branch: 'feat/web', group: 'frontend' } as Delivery,
  { directoryId: 10, projectName: 'api', branch: 'feat/api', group: 'backend' } as Delivery,
]
const ctx: Context = {
  teamId: 1, actors: [human, ...bots], squads: [], workflows: [],
  requirement: { id: 9, squadId: 0, workflowId: 0, title: '退款', projects },
}
const snapshot = JSON.stringify({ title: '退款', acceptance: '重试3次', children: [] })
const signed: Handoff = {
  requirementId: 9, revision: 2, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, summary: '确认', createdAt: '', reason: '', local: true,
  questions: [{
    id: 'q1', question: '几次？', revision: 1, impact: '国内', suggestion: '', required: true,
    answer: '额外 3 次', answerState: 'confirmed', answerActorId: 1,
  }],
}
const env: Environment = { snapshot, actors: ctx.actors, history: [signed], cloud: false, projects }

describe('统一编排上下文信封 (TS 契约)', () => {
  it('签署前节点退化为 0 仓，签署后节点规范排序并按 local 模式剥离客户端需求与结论', () => {
    const plan = resolvePlan(ctx, { workflow: 'full' })
    let run = start(plan, snapshot)
    const early = requestFor(run, env)
    const earlyWire = toWireDraftRequest(early, 'space-1', false)
    expect(earlyWire.mode).toBe('local')
    expect(earlyWire.spaceKey).toBe('space-1')
    expect(earlyWire.revision).toBe(0)
    expect(earlyWire.targets).toEqual([])
    const earlyPayload = JSON.parse(earlyWire.payload)
    expect(earlyPayload.requirement).toBeUndefined()
    expect(earlyPayload.decisions).toBeUndefined()
    expect(earlyPayload.requiredOutputs).toEqual(['已知事实', '待决策问题', '验收建议'])

    run = advance(run, env, { kind: 'pass', text: '主持完成' })
    run = advance(run, env, { kind: 'pass', text: '评审完成' })
    run = advance(run, env, { kind: 'freeze' })
    const arch = requestFor(run, env)
    const archWire = toWireDraftRequest(arch, 'space-1', false)
    expect(archWire.revision).toBe(2)
    expect(archWire.slot).toBe('architect')
    expect(archWire.targets).toEqual([
      { directoryId: 10, group: 'backend', branch: 'feat/api' },
      { directoryId: 20, group: 'frontend', branch: 'feat/web' },
    ])
    const archPayload = JSON.parse(archWire.payload)
    expect(archPayload.requirement).toBeUndefined()
    expect(archPayload.decisions).toBeUndefined()
    expect(archPayload.inputs).toHaveLength(1)
  })

  it('local 缺少 spaceKey 显式阻断，cloud 模式隔离 spaceKey 与 targets', () => {
    const run = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    const req = requestFor(run, env)
    expect(() => toWireDraftRequest(req, undefined, false)).toThrow('工作区标识')
    const cloudWire = toWireDraftRequest(req, 'should-ignore', true)
    expect(cloudWire.mode).toBe('cloud')
    expect(cloudWire.spaceKey).toBe('')
    expect(cloudWire.targets).toEqual([])
    expect(JSON.parse(cloudWire.payload).requirement.title).toBe('退款')
  })

  it('batch.ts 透传 DraftRequest，并在执行期间目标分支变更时丢弃过期建议', async () => {
    const plan = resolvePlan(ctx, { workflow: 'signed', experts: ['sre', 'sql_review'], parallel: true })
    let run = advance(start(plan, snapshot), env, { kind: 'freeze' })
    const seen: DraftRequest[] = []
    await runBatch(run, () => env, async (_p, _m, _prompt, req) => {
      if (req) seen.push(req)
      return { output: 'ok', findings: [] }
    }, next => { run = next }, () => seen.length >= 1)
    expect(seen).toHaveLength(1)
    expect(seen[0].draft.targets).toHaveLength(2)

    let currentEnv = env
    const wave = advance(start(resolvePlan(ctx, { workflow: 'signed', experts: ['sre', 'sql_review'], parallel: true }), snapshot), env, { kind: 'freeze' })
    const ready = advance(wave, env, { kind: 'pass', text: '拆分' })
    await expect(parallelDrafts(ready, () => currentEnv, async () => {
      currentEnv = { ...env, projects: [projects[0], { ...projects[1], branch: 'feat/moved' }] }
      return { output: '过期建议', findings: [] }
    }, () => {})).rejects.toThrow(/已变化|目标/)
  })
})
