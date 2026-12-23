import { render } from 'vitest-browser-react'
import { describe, expect, it, vi } from 'vitest'
import { WorkflowDelivery, deliveryOptions } from '@/components/workspace/requirement/workflow-delivery'
import type { TeamActor } from '@/lib/cloud/types'
import type { Delivery } from '@/lib/mygo'
import { emptyPending } from '@/lib/orchestration/checkpoint'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import type { enqueue, JobControl } from '@/lib/orchestration/queue'
import { advance, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const editWorkflowMock = vi.fn<(...args: unknown[]) => Promise<unknown>>()

vi.mock('mygo-runtime', () => ({
  call: vi.fn(),
  event: () => ({ on: () => () => {} }),
  Channel: class {
    constructor(_onMessage?: (msg: unknown) => void) {}
    close() {}
  },
}))
vi.mock('@/lib/mygo-automation', () => ({
  Automation: {
    editWorkflow: (...args: unknown[]) => editWorkflowMock(...args),
    verifyWorkflow: vi.fn(),
    openAutomationDirectory: vi.fn(),
  },
}))
vi.mock('@/lib/cloud/local-git-bridge', () => ({
  gitScope: () => JSON.stringify(['prof-1', 'https://sb.local:u1:10', 1]),
}))

describe('Phase 1-B-F3 Browser 行为验证', () => {
  it('WorkflowDelivery 不透传客户端签署结论，且在租约丢失时停止派发未启动分支', async () => {
    const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
    const coder: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
    const projects: Delivery[] = [
      { projectId: 101, directoryId: 11, projectName: 'api', path: '/tmp/api', group: 'backend', state: 'todo', branch: 'feat/1', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState: 'manual' },
      { projectId: 102, directoryId: 12, projectName: 'web', path: '/tmp/web', group: 'frontend', state: 'todo', branch: 'feat/2', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState: 'manual' },
      { projectId: 103, directoryId: 13, projectName: 'worker', path: '/tmp/worker', group: 'jobs', state: 'todo', branch: 'feat/3', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState: 'manual' },
    ]
    const snapshot = JSON.stringify({ title: '云端多仓', scope: '国内', implementation: '改接口', acceptance: 'AC1 闭环', children: [] })
    const signed: Handoff = {
      requirementId: 50, revision: 1, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
      action: 'confirm', status: 'confirmed', snapshot, summary: '确认', createdAt: '', reason: '', local: false,
      questions: [{ id: 'q1', question: '重试上限？', impact: '国内', suggestion: '', required: true, revision: 1, answer: '额外手动 3 次', answerState: 'confirmed', answerActorId: 1, answerActorName: '产品', answerAt: '', needsRevision: false }],
    }
    const env: Environment = { snapshot, history: [signed], actors: [owner, coder], userId: 'u1', cloud: true, localExecution: true, projects }
    const ctx: Context = {
      teamId: 10, cloud: true, actors: [owner, coder], squads: [], workflows: [],
      requirement: { id: 50, workflowId: 0, squadId: 0, engineerId: 1, assigneeActorId: 1, key: 'T-50', title: '云端多仓', scope: '国内', implementation: '改接口', acceptance: 'AC1 闭环', background: '', state: 'todo', priority: 'p1', category: 'feature', versionId: 1, direction: '', assignee: '', projects, revision: 1, sortOrder: 0, updatedAt: '' },
    }
    const plan = resolvePlan(ctx, {}, { bindings: { coder: 2 } })
    let run = start(plan, snapshot)
    while (run.plan.steps[run.cursor]?.slot !== 'coder') {
      const slot = run.plan.steps[run.cursor].slot
      run = advance(run, env, slot === 'freeze' ? { kind: 'freeze' } : { kind: 'pass', text: slot === 'contract' ? 'field:string' : 'ok' })
    }

    const controller = new AbortController()
    const control: JobControl = { jobId: 'job-multi-1', signal: controller.signal, credentials: () => ({ leaseId: 'private-id', leaseToken: 'private-token' }) }
    let calls = 0
    editWorkflowMock.mockImplementation(async (arg: unknown) => {
      const req = arg as { projectId: number }
      calls++
      if (calls === 1) {
        controller.abort(new Error('任务执行租约已过期'))
        throw controller.signal.reason
      }
      return { artifact: '20261222-' + req.projectId, digest: 'd', directory: '', branch: 'feat/1', baseCommit: 'abc', summary: 'ok', changes: [{ path: 'a.ts', status: 'M' }], moreChanges: false }
    })

    let performErr: unknown
    const perform = async (_label: string, execute: Parameters<typeof enqueue>[4]) => {
      try {
        await execute(async () => {}, control)
      } catch (e) {
        performErr = e
      }
    }
    const options = deliveryOptions(run, projects, [owner, coder], true, true, new Map())
    const screen = await render(
      <WorkflowDelivery
        run={run}
        spaceKey=""
        cloud={true}
        cloudTeamId={10}
        desktop={true}
        localArtifacts={new Map()}
        projects={projects}
        options={options}
        env={() => env}
        perform={perform}
        value={emptyPending}
        actors={[owner, coder]}
        primary={true}
        locked={false}
        onError={() => {}}
      />,
    )

    const btn = screen.getByRole('button', { name: /并行改码/ })
    await btn.click()

    await vi.waitFor(() => {
      if (performErr && editWorkflowMock.mock.calls.length === 0) throw performErr
      expect(editWorkflowMock).toHaveBeenCalled()
    })
    const firstReq = editWorkflowMock.mock.calls[0][0] as { context: string, jobId: string, leaseId: string }
    const parsedCtx = JSON.parse(firstReq.context) as { decisions?: [string, string][] }
    expect(parsedCtx.decisions).toBeUndefined()
    expect(firstReq.jobId).toBe('job-multi-1')
    expect(firstReq).toMatchObject({ leaseId: 'private-id', leaseToken: 'private-token', runId: run.runId, stepId: run.plan.steps[run.cursor].id })
    expect(firstReq.context).not.toContain('private-token')
    // Branch 3 must never be dispatched after abort on branch 1!
    expect(editWorkflowMock.mock.calls.length).toBeLessThan(3)
    expect(performErr).toBe(controller.signal.reason)
  })
})
