import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkflowTask } from '@/components/workspace/requirement/workflow-task'
import type { TeamActor } from '@/lib/cloud/types'
import type { Delivery } from '@/lib/mygo'
import { emptyPending } from '@/lib/orchestration/checkpoint'
import { targetOf, toArtifactProbeMap } from '@/lib/orchestration/delivery'
import { sha256Hex } from '@/lib/orchestration/hash'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import type { enqueue, JobControl } from '@/lib/orchestration/queue'
import { advance, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const editWorkflowMock = vi.fn<(...args: unknown[]) => Promise<unknown>>()
const cancelWorkflowJobMock = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})

vi.mock('mygo-runtime', () => ({
  Channel: class {
    constructor(public onMessage?: (msg: string) => void) {}
    close() {}
  },
  call: vi.fn(),
  event: () => ({ on: () => () => {} }),
}))
vi.mock('@/lib/mygo-automation', () => ({
  Automation: {
    editWorkflow: (...args: unknown[]) => editWorkflowMock(...args),
    verifyWorkflow: vi.fn(),
    cancelWorkflowJob: (...args: unknown[]) => cancelWorkflowJobMock(...args),
    openAutomationDirectory: vi.fn(),
  },
}))
vi.mock('@/lib/cloud/local-git-bridge', () => ({
  gitScope: () => JSON.stringify(['prof-1', 'https://sb.local:u1:10', 1]),
}))

const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
const coder: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const tester: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

const OID_1 = '0123456789abcdef0123456789abcdef01234567'
const DIG_1 = sha256Hex('f4-v1')
const DIG_2 = sha256Hex('f4-v2')

const snapshot = JSON.stringify({ title: '跨设备闭环', scope: '国内', implementation: '', acceptance: 'AC1 可复验', children: [] })
const signed: Handoff = {
  requirementId: 77, revision: 1, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
}

function makeDelivery(directoryId: number, bindingState?: Delivery['bindingState']): Delivery {
  return {
    projectId: 42, directoryId, projectName: 'billing', path: '/local/' + directoryId,
    group: 'backend', state: 'todo', branch: 'feat/f4', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

function buildScenario(dev: Delivery) {
  const ctx: Context = {
    teamId: 10, cloud: true, actors: [owner, coder, tester], squads: [], workflows: [],
    requirement: { id: 77, squadId: 0, workflowId: 0, projects: [dev] },
  }
  const env: Environment = { snapshot, history: [signed], actors: ctx.actors, userId: 'u1', cloud: true, localExecution: true, projects: [dev] }
  let run = advance(start(resolvePlan(ctx, { workflow: 'signed' }), snapshot), env, { kind: 'freeze' })
  run = advance(run, env, { kind: 'pass', text: '任务拆解' })
  run = advance(run, env, {
    kind: 'edit',
    product: {
      target: targetOf(dev, true),
      result: {
        artifact: '20261223-101', digest: DIG_1, directory: '', branch: 'feat/f4', baseCommit: OID_1,
        summary: 'init', changes: [{ path: 'a.ts', status: 'M' }], moreChanges: false,
      },
    },
    text: 'init',
  })
  return { run, env }
}

describe('Phase 1-B-F4 需求详情编排 Browser 验收测试', () => {
  it.each(['missing', 'present'] as const)('%s 副本退回后通过显式确认完成新交付，保留旧记录', async state => {
    editWorkflowMock.mockReset()
    const devB = makeDelivery(19, 'manual')
    const { run: initial, env } = buildScenario(devB)
    let run = advance(initial, env, { kind: 'pass', text: '研发交付' })
    run = advance(run, env, {
      kind: 'verify',
      check: { artifact: '20261223-101', digest: DIG_1, base: OID_1, status: 'failed', report: 'AC1 failed', diff: '' },
      text: 'failed',
    })
    run = advance(run, env, { kind: 'reject', text: '异机退回重新生成' })

    editWorkflowMock.mockResolvedValue({
      artifact: '20261223-202', digest: DIG_2, directory: '', branch: 'feat/f4', baseCommit: OID_1,
      summary: 'regen', changes: [{ path: 'a.ts', status: 'M' }], moreChanges: false,
    })
    if (state === 'present') editWorkflowMock.mockRejectedValueOnce(Error('[ARTIFACT_TARGET_CHANGED] 基准分支或仓库目标已变化'))
    const control: JobControl = { jobId: 'job-f4-regen', signal: new AbortController().signal }
    let committed = run
    const perform = async (_label: string, exec: Parameters<typeof enqueue>[4]) => {
      try { await exec(async next => { if (next.run) committed = next.run }, control) }
      catch (e) { if (!(e instanceof Error && e.message.includes('[ARTIFACT_TARGET_CHANGED]'))) throw e }
    }
    const localArtifacts = toArtifactProbeMap([{ artifact: '20261223-101', state }])

    await render(
      <WorkflowTask
        run={run}
        record={{ policy: {}, run }}
        actors={[owner, coder, tester]}
        projects={[devB]}
        env={() => env}
        perform={perform}
        value={emptyPending}
        pending={() => {}}
        desktop={true}
        cloud={true}
        cloudTeamId={10}
        localArtifacts={localArtifacts}
        busy={false}
        locked={false}
        readOnly={false}
        batch={false}
        canParallel={false}
        sequence={[]}
        error=""
        fatal=""
        owner="Coder"
        onError={() => {}}
        onTransfer={() => {}}
        onFreeze={() => {}}
        onPass={() => {}}
        onReject={() => {}}
        onDraft={() => {}}
        onBatch={() => {}}
        onPause={() => {}}
      />,
    )

    if (state === 'present') {
      await expect.element(page.getByRole('button', { name: '重新生成独立副本' })).not.toBeInTheDocument()
      await page.getByRole('button', { name: '沿用副本修复' }).click()
      await expect.element(page.getByText('基准分支或仓库目标已变化', { exact: true })).toBeVisible()
    } else await expect.element(page.getByText('副本由团队其他设备生成')).toBeVisible()
    await page.getByRole('button', { name: '重新生成独立副本' }).click()
    await expect.element(page.getByText(/原副本未提交的修改不会自动传递到本机/)).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '重新生成独立副本' }).click()

    expect(editWorkflowMock).toHaveBeenCalledTimes(state === 'present' ? 2 : 1)
    expect(committed.log.map(e => e.product?.result.artifact).filter(Boolean)).toEqual(['20261223-101', '20261223-202'])
    expect(committed.log.find(e => e.kind === 'verify')?.check?.status).toBe('failed')
    const sent = editWorkflowMock.mock.calls.at(-1)![0] as { artifact: string; context: string }
    expect(sent.artifact).toBe('')
    expect(JSON.parse(sent.context)).toMatchObject({ intent: 'regenerate', regeneratedFrom: '20261223-101' })
  })

  it('本机有副本但绑定失效时展示阻断说明，manual 验收不显示为已自动通过', async () => {
    const unbound = makeDelivery(0)
    const { run: initial, env } = buildScenario(makeDelivery(7, 'manual'))
    let run = advance(initial, env, { kind: 'pass', text: '研发交付' })
    run = advance(run, env, {
      kind: 'verify',
      check: { artifact: '20261223-101', digest: DIG_1, base: OID_1, status: 'manual', report: 'diff ok', diff: '' },
      text: 'manual',
    })
    run = advance(run, env, { kind: 'pass', text: '人工测试完成', evidence: { AC1: '人工核对' } })

    const localArtifacts = toArtifactProbeMap([{ artifact: '20261223-101', state: 'present' }])
    await render(
      <WorkflowTask
        run={run}
        record={{ policy: {}, run }}
        actors={[owner, coder, tester]}
        projects={[unbound]}
        env={() => ({ ...env, projects: [unbound] })}
        perform={async () => {}}
        value={emptyPending}
        pending={() => {}}
        desktop={true}
        cloud={true}
        cloudTeamId={10}
        localArtifacts={localArtifacts}
        busy={false}
        locked={false}
        readOnly={false}
        batch={false}
        canParallel={false}
        sequence={[]}
        error=""
        fatal=""
        owner="产品"
        onError={() => {}}
        onTransfer={() => {}}
        onFreeze={() => {}}
        onPass={() => {}}
        onReject={() => {}}
        onDraft={() => {}}
        onBatch={() => {}}
        onPause={() => {}}
      />,
    )

    await expect.element(page.getByText('仅能人工验证（未自动测试）')).toBeVisible()
    await expect.element(page.getByText('本机有副本但绑定失效')).toBeVisible()
    await expect.element(page.getByText('当前存在验收阻断项')).toBeVisible()
    await expect.element(page.getByText('独立验证通过')).not.toBeInTheDocument()
  })
})
