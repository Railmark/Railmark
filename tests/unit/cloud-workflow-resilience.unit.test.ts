import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCloudDraftBinding } from '@/components/workspace/requirement/use-workflow-record'
import type { TeamActor } from '@/lib/cloud/types'
import { serializeCloudWorkflowRecord } from '@/lib/cloud/workflow-record-repository'
import type { Delivery } from '@/lib/mygo'
import { emptyPending, type Checkpoint } from '@/lib/orchestration/checkpoint'
import { toWireDraftRequest } from '@/lib/orchestration/draft'
import { openJournal } from '@/lib/orchestration/journal'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { enqueue } from '@/lib/orchestration/queue'
import { advance, requestFor, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const memStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}

function makeDelivery(projectId: number, directoryId: number, group = 'backend', bindingState?: Delivery['bindingState'], branch = 'feat/a'): Delivery {
  return {
    projectId, directoryId, projectName: 'proj-' + projectId, path: '/local/' + directoryId,
    group, state: 'todo', branch, baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

describe('Phase 1-B 续租容错、防抖落盘与云端草稿作用域', () => {
  afterEach(() => { vi.useRealTimers() })

  it('单次瞬时网络续租失败可自愈，连续两次失败或致命错误立即中止且不掩盖业务错误', async () => {
    vi.useFakeTimers()
    let renewCount = 0
    let renewOutcomes: Array<Error | null> = [Error('network timeout'), null, Error('fetch failed'), null]
    let failWrites = false
    let rev = 0
    const journal = await openJournal(memStorage(), 'cloud:req:201', {
      key: 'req:201',
      command: async (expected, body, owner) => {
        if (!body && owner) {
          const outcome = renewOutcomes[renewCount++] ?? null
          if (outcome) throw outcome
          return { locked: true, revision: rev, body: '' }
        }
        if (!body) return { locked: false, revision: rev, body: '' }
        if (failWrites) throw Error('租约已过期')
        if (expected !== rev) throw Error('CAS conflict')
        rev += 1
        return { locked: false, revision: rev, body: '' }
      },
    })

    // 1) Transient error at 20s -> recovered at 40s -> transient error at 60s -> finishes cleanly.
    await enqueue('cloud:req:201:ok', journal, '起草', () => {}, async commit => {
      await vi.advanceTimersByTimeAsync(20_000)
      await vi.advanceTimersByTimeAsync(20_000)
      await vi.advanceTimersByTimeAsync(20_000)
      await commit({ pending: { ...emptyPending, text: 'recovered' } })
    })
    expect(renewCount).toBe(3)
    expect(journal.current().pending?.text).toBe('recovered')

    // 2) Two consecutive transient errors abort the job.
    renewCount = 0
    renewOutcomes = [Error('net-1'), Error('net-2')]
    await expect(enqueue('cloud:req:201:two', journal, '起草', () => {}, async commit => {
      await vi.advanceTimersByTimeAsync(40_000)
      await commit({ pending: { ...emptyPending, text: 'should-fail' } })
    })).rejects.toThrow('net-2')

    // 3) Fatal lease error aborts immediately on first failure.
    renewCount = 0
    renewOutcomes = [Error('租约已过期')]
    await expect(enqueue('cloud:req:201:fatal', journal, '起草', () => {}, async commit => {
      await vi.advanceTimersByTimeAsync(20_000)
      await commit({ pending: { ...emptyPending, text: 'fatal-fail' } })
    })).rejects.toThrow('租约已过期')

    // 4) Business error is preserved even when writing interrupted status fails.
    renewCount = 0
    renewOutcomes = []
    await expect(enqueue('cloud:req:201:mask', journal, '起草', () => {}, async () => {
      failWrites = true
      throw Error('原始业务错误')
    })).rejects.toThrow('原始业务错误')
  })

  it('防抖合并 10 次输入为 1 次 RPC、changed 在防抖期间返回 false，非防抖与 flush 严格保序', async () => {
    vi.useFakeTimers()
    let rev = 0
    const writes: string[] = []
    let failNext = false
    const journal = await openJournal(memStorage(), 'cloud:req:202', {
      key: 'req:202',
      serialize: serializeCloudWorkflowRecord,
      command: async (expected, body) => {
        if (!body) return { locked: false, revision: rev, body: '' }
        if (failNext) throw Error('其他窗口已修改编排')
        if (expected !== rev) throw Error('CAS conflict')
        rev += 1
        writes.push(body)
        return { locked: false, revision: rev, body: '' }
      },
    })

    // 10 rapid debounced edits -> 1 trailing RPC with final text.
    const batch: Promise<void>[] = []
    for (let i = 1; i <= 10; i++) {
      const prev = journal.current()
      const next: Checkpoint = { ...prev, pending: { ...emptyPending, text: 'draft-' + i } }
      batch.push(journal.save(prev, next, '', { debounceMs: 500 }))
    }
    expect(journal.current().pending?.text).toBe('draft-10')
    expect(await journal.changed()).toBe(false)
    expect(writes).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(500)
    await Promise.all(batch)
    expect(writes).toHaveLength(1)
    expect(JSON.parse(writes[0]).pending.text).toBe('draft-10')

    // Debounced edit followed immediately by non-debounced write cancels timer & writes cleanly with zero CAS conflict.
    const pDebounced = journal.save(
      journal.current(),
      { ...journal.current(), pending: { ...emptyPending, text: 'typing' } },
      '',
      { debounceMs: 500 },
    )
    const pImmediate = journal.save(
      journal.current(),
      { ...journal.current(), policy: { workflow: 'light' }, pending: { ...emptyPending, text: 'submitted' } },
    )
    await Promise.all([pDebounced, pImmediate])
    await vi.advanceTimersByTimeAsync(1000)
    expect(writes).toHaveLength(2)
    expect(JSON.parse(writes[1]).pending.text).toBe('submitted')

    // flush() dispatches pending debounced write immediately without waiting for timer.
    const pFlushed = journal.save(
      journal.current(),
      { ...journal.current(), pending: { ...emptyPending, text: 'before-hide' } },
      '',
      { debounceMs: 500 },
    )
    await journal.flush()
    await pFlushed
    expect(writes).toHaveLength(3)
    expect(JSON.parse(writes[2]).pending.text).toBe('before-hide')

    // Rejection propagates to all waiters in a debounced batch.
    failNext = true
    const errA = journal.save(journal.current(), { ...journal.current(), pending: { ...emptyPending, text: 'e1' } }, '', { debounceMs: 500 })
    const errB = journal.save(journal.current(), { ...journal.current(), pending: { ...emptyPending, text: 'e2' } }, '', { debounceMs: 500 })
    const settled = Promise.allSettled([errA, errB])
    await vi.advanceTimersByTimeAsync(500)
    const results = await settled
    expect(results.every(r => r.status === 'rejected')).toBe(true)
  })

  it('buildCloudDraftBinding 与 toWireDraftRequest 在签署前与 0 目标下仍携带作用域，签署后按计划过滤去重排序', () => {
    const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
    const bot: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Bot', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'architect' } }
    const clarifier: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: '主持', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'clarifier' } }
    const snapshot = JSON.stringify({ title: '云端草稿', scope: '国内', implementation: '', acceptance: 'AC1', children: [] })
    const signed: Handoff = {
      requirementId: 50, revision: 3, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
      action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
    }
    const p2 = makeDelivery(20, 8, 'frontend', 'auto', 'feat/fe')
    const p1 = makeDelivery(10, 4, 'backend', 'manual', 'feat/be')
    const pExtra = makeDelivery(30, 9, 'extra', 'auto', 'feat/extra')
    const pUnbound = makeDelivery(10, 0, 'backend', 'unmatched', 'feat/be')
    const ctx: Context = {
      teamId: 10, cloud: true, actors: [owner, bot, clarifier], squads: [], workflows: [],
      requirement: { id: 50, squadId: 0, workflowId: 0, projects: [p2, p1] },
    }
    const env: Environment = {
      snapshot, actors: ctx.actors, history: [signed], cloud: true, localExecution: true, userId: 'u1', projects: [p2, p1],
    }

    // Pre-freeze: binding still carries gitScope + cloudTeamId, with empty targets.
    const preRun = start(resolvePlan(ctx, { workflow: 'full' }), snapshot)
    const preBinding = buildCloudDraftBinding(true, true, 10, preRun, [p2, p1])
    expect(preBinding).toMatchObject({ cloudTeamId: 10, targets: [] })
    expect(preBinding?.gitScope).toBeTruthy()
    const preWire = toWireDraftRequest(requestFor(preRun, env), undefined, true, preBinding)
    expect(preWire.gitScope).toBe(preBinding?.gitScope)
    expect(preWire.cloudTeamId).toBe(10)
    expect(preWire.targets).toEqual([])

    // Post-freeze: filters to plan.targets, requires local binding, deduplicates, and sorts deterministically.
    const postRun = advance(start(resolvePlan(ctx, { workflow: 'signed' }), snapshot), env, { kind: 'freeze' })
    const postBinding = buildCloudDraftBinding(true, true, 10, postRun, [p2, pExtra, pUnbound, p1, p1])
    expect(postBinding?.targets).toEqual([
      { projectId: 10, directoryId: 4, group: 'backend', branch: 'feat/be' },
      { projectId: 20, directoryId: 8, group: 'frontend', branch: 'feat/fe' },
    ])
    const postWire = toWireDraftRequest(requestFor(postRun, env), undefined, true, postBinding)
    expect(postWire.gitScope).toBe(postBinding?.gitScope)
    expect(postWire.cloudTeamId).toBe(10)
    expect(postWire.targets).toEqual(postBinding?.targets)

    // Zero bound targets after freeze still sends gitScope + cloudTeamId with empty targets.
    const zeroBinding = buildCloudDraftBinding(true, true, 10, postRun, [pUnbound])
    expect(zeroBinding).toMatchObject({ cloudTeamId: 10, targets: [] })
    const zeroWire = toWireDraftRequest(requestFor(postRun, env), undefined, true, zeroBinding)
    expect(zeroWire.gitScope).toBe(zeroBinding?.gitScope)
    expect(zeroWire.targets).toEqual([])
  })
})
