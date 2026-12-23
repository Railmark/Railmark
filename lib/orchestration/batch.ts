import { canDraftWorkflow } from './providers'
import type { TeamActor } from '../cloud/types'
import type { WorkflowReply } from '../mygo-automation'
import type { DraftRequest } from './draft'
import { advance, requestFor, type Environment, type Run } from './run'

type Call = (provider: string, model: string, prompt: string, req?: DraftRequest) => Promise<WorkflowReply>
type Save = (run: Run) => unknown

export function draftBatch(run: Run, actors: TeamActor[]) {
  const result = []
  for (const step of run.plan.steps.slice(run.cursor, run.cursor + 6)) {
    if (!['clarifier', 'spec_reviewer', 'architect', 'sre', 'contract', 'sql_review'].includes(step.slot) ||
      step.approverId || (step.slot === 'contract' && run.plan.targets?.length > 1)) break
    if (run.plan.pool && (!step.actorId || !run.plan.pool.includes(step.actorId))) break
    const actor = actors.find(a => a.teamId === run.plan.teamId && a.id === step.actorId)
    if (step.actorId != null && (!actor?.enabled || actor.kind !== 'bot' || actor.triggerMode !== 'auto')) break
    const provider = actor?.botEngine ?? 'codex'
    if (!canDraftWorkflow(provider)) break
    result.push({ id: step.id, label: step.label, provider, model: actor?.botConfig?.modelOverride ?? '' })
  }
  return result
}

export function staged(run: Run, cursor = run.cursor) {
  const step = run.plan.steps[cursor]
  if (!step?.wave) return
  const last = run.log.findLast(e => e.kind === 'reject' || (e.step.id === step.id && !e.expert))
  if (last?.kind === 'draft' && last.step.actorId === step.actorId) return last
}

export function waveSize(run: Run) {
  const wave = run.plan.steps[run.cursor]?.wave
  let count = 1
  while (wave && run.plan.steps[run.cursor + count]?.wave === wave) count++
  return count
}

// Fork from one snapshot. Each completed sibling is saved as a draft even
// if another fails. Manual nodes never advance as a side effect of drafting.
export async function parallelDrafts(initial: Run, env: () => Environment, call: Call, checkpoint: Save, limit = 6, signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
  const count = Math.min(limit, waveSize(initial))
  const jobs = Array.from({ length: count }, (_, i) => {
    const view = { ...initial, cursor: initial.cursor + i }
    return { view, req: staged(view) ? undefined : requestFor(view, env()) }
  })
  let run = initial
  let serial = Promise.resolve()
  const results = await Promise.allSettled(jobs.map(async ({ view, req }) => {
    if (!req) return
    if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
    let reply: WorkflowReply | undefined, error: unknown
    try { reply = await call(req.provider, req.model, req.prompt, req) } catch (e) { error = e }
    serial = serial.then(async () => {
      if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
      const after = env()
      if (JSON.stringify(requestFor(view, after)) !== JSON.stringify(req)) throw Error('输入已变化，已丢弃过期建议')
      const updated = advance(view, after, reply ? { kind: 'draft', text: reply.output, items: reply.items } :
        { kind: 'error', text: error instanceof Error ? error.message : '生成失败' })
      run = { ...run, log: [...run.log, updated.log.at(-1)!] }
      await checkpoint(run)
    })
    await serial
    if (!reply) throw error
  }))
  const failure = results.find(r => r.status === 'rejected')
  if (failure) throw failure.reason
  return run
}

export async function runBatch(initial: Run, env: () => Environment, call: Call, checkpoint: Save, stop: () => boolean, signal?: AbortSignal) {
  let run = initial
  const expected = draftBatch(initial, env().actors)
  while (expected.length && !stop()) {
    if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
    const count = Math.min(waveSize(run), expected.length)
    if (JSON.stringify(expected.slice(0, count)) !== JSON.stringify(draftBatch(run, env().actors).slice(0, count)))
      throw Error('成员或模型配置已变更，已暂停')
    if (run.plan.steps[run.cursor].wave) {
      run = await parallelDrafts(run, env, call, checkpoint, count, signal)
      for (let i = 0; i < count; i++) {
        if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
        run = advance(run, env(), { kind: 'proposal', text: staged(run)!.text, items: staged(run)?.output?.items })
        await checkpoint(run)
      }
    } else {
      const req = requestFor(run, env())
      let reply
      try { reply = await call(req.provider, req.model, req.prompt, req) }
      catch (err) {
        if (signal?.aborted) throw err
        await checkpoint(advance(run, env(), { kind: 'error', text: err instanceof Error ? err.message : '生成失败' }))
        throw err
      }
      if (signal?.aborted) throw signal.reason ?? Error('任务已取消')
      const after = env()
      if (JSON.stringify(req) !== JSON.stringify(requestFor(run, after))) throw Error('输入已变化，已丢弃过期建议')
      run = advance(run, after, { kind: 'proposal', text: reply.output, items: reply.items })
      await checkpoint(run)
    }
    expected.splice(0, count)
  }
}
